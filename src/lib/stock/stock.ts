import { Prisma } from "../../generated/prisma/client";
import { assertPeriodOpen, type BranchRef } from "../accounting/journal";
import { advisoryLock } from "../core/lock";
import { serialsIn, serialsOut } from "./serial";
import { StockError } from "./stock-error";
import { postAdjustmentJournal } from "./stock-journal";
import { assertNotCounted, openReplay, type Recost } from "./stock-replay";

export { StockError } from "./stock-error";

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;
type Tx = Prisma.TransactionClient;

/** Sisa kekurangan sebuah usage: qty - ditutup barang masuk - dikembalikan (retur/void) tanpa lapisan. */
const OPEN_SHORTAGE = Prisma.sql`(u."qty" - u."coveredQty" - COALESCE((
  SELECT -SUM(r."qty") FROM "StockLayerUsage" r WHERE r."sourceUsageId" = u."id" AND r."layerId" IS NULL), 0))`;

const round2 = (v: Dec) => v.toDecimalPlaces(2, D.ROUND_HALF_UP);
const round6 = (v: Dec) => v.toDecimalPlaces(6, D.ROUND_HALF_UP);

/** Total kekurangan stok minus yang masih terbuka untuk satu item di satu gudang. */
export async function openShortageQty(tx: Tx, itemId: number, warehouseId: number): Promise<Dec> {
  const r = await tx.$queryRaw<{ n: string }[]>`
    SELECT COALESCE(SUM(${OPEN_SHORTAGE}), 0)::text AS n
    FROM "StockLayerUsage" u JOIN "StockMovement" m ON m."id" = u."movementId"
    WHERE u."layerId" IS NULL AND u."qty" > 0 AND ${OPEN_SHORTAGE} > 0
      AND m."itemId" = ${itemId} AND m."warehouseId" = ${warehouseId}`;
  return new D(r[0].n);
}

export type StockInLine = {
  itemId: number;
  warehouseId: number;
  qty: Dec | string; // satuan dasar, > 0
  unitCost: Dec | string; // per satuan dasar, >= 0
  layerDate?: Date; // tanggal lapisan; bawaan = tanggal dokumen (transfer memakai tanggal lapisan asal)
  docLineId?: number;
  stockLineId?: number;
  serials?: string[]; // wajib tepat sebanyak qty untuk item berseri; hanya dipakai postStockIn
};
export type StockInDone = {
  itemId: number;
  warehouseId: number;
  movementId: number;
  layerId: number;
  value: Dec;
  coveredQty: Dec; // bagian yang menutup kekurangan stok minus
  adjustment: Dec; // selisih HPP bertanda: biaya nyata - biaya sementara (positif = HPP naik)
  recosts: Recost[]; // tanggal mundur: selisih HPP transaksi yang sudah ada
};
/** replay: boleh bertanggal mundur, transaksi sesudahnya dihitung ulang. Hanya dinyalakan postStockIn dan postStockOut. */
type StockCtx = { refType: string; refNo: string; date: Date; replay?: boolean };

/** Kunci per (item, gudang), selalu urut agar dua transaksi tidak saling menunggu (deadlock). */
export async function lockStock(tx: Tx, pairs: { itemId: number; warehouseId: number }[]): Promise<void> {
  const keys = [
    ...new Set(pairs.map((p) => `${String(p.itemId).padStart(10, "0")}:${String(p.warehouseId).padStart(10, "0")}`)),
  ].sort();
  for (const k of keys) await advisoryLock(tx, `stock:${k}`);
}

/**
 * Tandai dokumen sedang diposting. false = sudah pernah diposting (jangan ulangi efeknya).
 * Dokumen yang pernah di-void tidak bisa diposting lagi dengan nomor yang sama.
 */
export async function beginPosting(tx: Tx, refType: string, refNo: string): Promise<boolean> {
  await advisoryLock(tx, `posting:${refType}:${refNo}`);
  const row = await tx.stockPosting.findUnique({ where: { refType_refNo: { refType, refNo } } });
  if (row) {
    if (row.voidedAt) throw new StockError(`Dokumen ${refNo} sudah dibatalkan, tidak bisa diposting lagi.`);
    return false;
  }
  await tx.stockPosting.create({ data: { refType, refNo } });
  return true;
}

/**
 * Satu barang masuk: lapisan baru, StockMovement, dan StockBalance bertambah.
 * Pemanggil wajib sudah memegang lockStock untuk pasangan ini (postStockIn melakukannya).
 */
export async function stockIn(tx: Tx, ctx: StockCtx, line: StockInLine): Promise<StockInDone> {
  const qty = new D(line.qty);
  const unitCost = round6(new D(line.unitCost));
  if (!qty.gt(0)) throw new StockError("Jumlah barang masuk harus lebih dari nol.");
  if (unitCost.isNegative()) throw new StockError("Harga pokok tidak boleh negatif.");

  const item = await tx.item.findUnique({ where: { id: line.itemId }, select: { code: true, type: true } });
  if (!item) throw new StockError(`Item #${line.itemId} tidak ditemukan.`);
  if (item.type !== "GOODS") throw new StockError(`Item ${item.code} bukan barang, tidak memiliki stok.`);

  await assertNotCounted(tx, { ...line, date: ctx.date, code: item.code });
  // Tanggal mundur di bawah pengeluaran yang sudah ada butuh hitung ulang FIFO.
  // Pengeluaran "_VOID" dikecualikan: itu penarikan barang masuk yang lapisannya masih utuh, tidak memakai lapisan lain.
  const later = await tx.stockMovement.findFirst({
    where: {
      itemId: line.itemId,
      warehouseId: line.warehouseId,
      qty: { lt: 0 },
      date: { gt: ctx.date },
      NOT: { refType: { endsWith: "_VOID" } },
    },
    select: { id: true },
  });
  if (later && !ctx.replay)
    throw new StockError(
      `Item ${item.code}: sudah ada pengeluaran setelah tanggal ini; dokumen ini tidak bisa bertanggal mundur.`,
    );
  // kekurangan lama yang sudah ditutup barang masuk sesudah tanggal ini seharusnya ditutup barang ini
  const coveredLater =
    ctx.replay &&
    !later &&
    (await tx.stockCover.findFirst({
      where: { layer: { itemId: line.itemId, warehouseId: line.warehouseId, date: { gt: ctx.date } } },
      select: { id: true },
    }));
  const replay = later || coveredLater ? await openReplay(tx, { ...line, date: ctx.date, code: item.code }) : null;

  // Tutup kekurangan stok minus lebih dulu (yang tertua dulu). Selisih biaya nyata dan sementara menjadi penyesuaian HPP.
  const open = replay
    ? []
    : await tx.$queryRaw<{ id: number; open: string; cost: string }[]>`
    SELECT u."id", (${OPEN_SHORTAGE})::text AS open, u."unitCost"::text AS cost
    FROM "StockLayerUsage" u JOIN "StockMovement" m ON m."id" = u."movementId"
    WHERE u."layerId" IS NULL AND u."qty" > 0 AND ${OPEN_SHORTAGE} > 0
      AND m."itemId" = ${line.itemId} AND m."warehouseId" = ${line.warehouseId}
    ORDER BY m."date", u."id"
    FOR UPDATE OF u`;
  let left = qty;
  let covered = new D(0);
  let adjustment = new D(0);
  const covers: { usageId: number; qty: Dec }[] = [];
  for (const u of open) {
    if (left.isZero()) break;
    const take = D.min(new D(u.open), left);
    await tx.stockLayerUsage.update({
      where: { id: u.id },
      data: { coveredQty: { increment: take }, coveredCost: { increment: round2(take.mul(unitCost)) } },
    });
    adjustment = adjustment.add(round2(take.mul(unitCost.sub(new D(u.cost)))));
    covers.push({ usageId: u.id, qty: take });
    covered = covered.add(take);
    left = left.sub(take);
  }

  const layer = await tx.stockLayer.create({
    data: {
      itemId: line.itemId,
      warehouseId: line.warehouseId,
      date: line.layerDate ?? ctx.date,
      qtyIn: qty,
      qtyRemaining: qty.sub(covered),
      unitCost,
      refType: ctx.refType,
      refNo: ctx.refNo,
      covers: { create: covers },
    },
    select: { id: true },
  });
  const value = round2(qty.mul(unitCost));
  const movement = await tx.stockMovement.create({
    data: {
      itemId: line.itemId,
      warehouseId: line.warehouseId,
      date: ctx.date,
      qty,
      cost: unitCost,
      value,
      refType: ctx.refType,
      refNo: ctx.refNo,
      docLineId: line.docLineId ?? null,
      stockLineId: line.stockLineId ?? null,
    },
    select: { id: true },
  });
  await tx.stockBalance.upsert({
    where: { itemId_warehouseId: { itemId: line.itemId, warehouseId: line.warehouseId } },
    update: { qty: { increment: qty } },
    create: { itemId: line.itemId, warehouseId: line.warehouseId, qty },
  });
  let recosts: Recost[] = [];
  if (replay) {
    replay.add({ id: layer.id, date: line.layerDate ?? ctx.date, cost: unitCost, qty, stored: qty });
    recosts = await replay.finish();
  }
  return {
    itemId: line.itemId,
    warehouseId: line.warehouseId,
    movementId: movement.id,
    layerId: layer.id,
    value,
    coveredQty: covered,
    adjustment,
    recosts,
  };
}

const recostLines = (d: { itemId: number; recosts: Recost[] }) => d.recosts.map((r) => ({ itemId: d.itemId, ...r }));

export type DocInput = { branch: BranchRef; refType: string; refNo: string; date: Date };

/** Pemeriksaan bersama satu dokumen stok. false = dokumen sudah pernah diposting. otherBranchId: cabang pengirim saat menerima transfer antar cabang. */
export async function openDocument(
  tx: Tx,
  input: DocInput,
  lines: { itemId: number; warehouseId: number }[],
  otherBranchId?: number,
): Promise<boolean> {
  if (lines.length === 0) throw new StockError("Dokumen tidak punya baris.");
  if (!(await beginPosting(tx, input.refType, input.refNo))) return false;
  await assertPeriodOpen(tx, input.branch, input.date);

  const gudang = await tx.warehouse.findMany({ where: { id: { in: lines.map((l) => l.warehouseId) } } });
  const byId = new Map(gudang.map((w) => [w.id, w]));
  for (const l of lines) {
    const w = byId.get(l.warehouseId);
    if (!w) throw new StockError(`Gudang #${l.warehouseId} tidak ditemukan.`);
    if (w.branchId !== input.branch.id && w.branchId !== otherBranchId)
      throw new StockError(`Gudang ${w.code} bukan milik cabang ini.`);
  }
  await lockStock(tx, lines);
  return true;
}

/**
 * Posting satu dokumen barang masuk. Aman dipanggil ulang: kedua kalinya tidak mengubah apa pun.
 * Bila ada kekurangan stok minus yang tertutup, jurnal penyesuaian HPP dibuat di transaksi yang sama
 * (gagal membuat jurnal = seluruh posting batal). Matikan dengan adjustmentJournal: false hanya bila
 * pemanggil menjurnalkan sendiri `totalAdjustment`.
 */
export async function postStockIn(
  tx: Tx,
  input: DocInput & { lines: StockInLine[]; adjustmentJournal?: boolean },
): Promise<{ alreadyPosted: boolean; done: StockInDone[]; totalValue: Dec; totalAdjustment: Dec }> {
  if (!(await openDocument(tx, input, input.lines))) {
    return { alreadyPosted: true, done: [], totalValue: new D(0), totalAdjustment: new D(0) };
  }
  const done: StockInDone[] = [];
  // kunci serial diambil sebelum nomor jurnal penyesuaian, sama seperti pada barang keluar
  await serialsIn(tx, input, input.lines);
  for (const l of input.lines) done.push(await stockIn(tx, { ...input, replay: true }, l));
  const totalAdjustment = done.reduce(
    (s, d) => d.recosts.reduce((x, r) => x.add(r.amount), s.add(d.adjustment)),
    new D(0),
  );
  if (input.adjustmentJournal !== false) {
    await postAdjustmentJournal(tx, {
      branch: input.branch,
      date: input.date,
      refType: input.refType,
      refNo: input.refNo,
      adjustments: done.flatMap((d) => [{ itemId: d.itemId, amount: d.adjustment }, ...recostLines(d)]),
    });
  }
  return { alreadyPosted: false, done, totalValue: done.reduce((s, d) => s.add(d.value), new D(0)), totalAdjustment };
}

export type StockOutLine = {
  itemId: number;
  warehouseId: number;
  qty: Dec | string; // satuan dasar, > 0
  docLineId?: number;
  stockLineId?: number;
  serials?: string[]; // wajib tepat sebanyak qty untuk item berseri; hanya dipakai postStockOut
  /** Retur beli: lapisan dari dokumen ini dipakai lebih dulu (yang biayanya sama paling dulu), sisanya FIFO biasa. */
  preferLayer?: { refType: string; refNo: string; unitCost: Dec };
};
export type StockOutDone = {
  itemId: number;
  warehouseId: number;
  movementId: number;
  qty: Dec;
  totalCost: Dec; // HPP total baris (positif, 2 desimal), untuk jurnal dan DocumentLine.cost
  unitCost: Dec; // rata-rata per satuan dasar (6 desimal)
  shortageQty: Dec; // bagian yang tidak punya lapisan (stok minus)
  recosts: Recost[]; // tanggal mundur: selisih HPP transaksi ini dan sesudahnya
};

/**
 * Satu barang keluar dengan FIFO: lapisan tertua dulu. Kekurangan memakai Item.costPrice dengan layerId kosong.
 * Stok boleh menjadi minus. Pemanggil wajib sudah memegang lockStock (postStockOut melakukannya).
 */
export async function stockOut(tx: Tx, ctx: StockCtx, line: StockOutLine): Promise<StockOutDone> {
  const qty = new D(line.qty);
  if (!qty.gt(0)) throw new StockError("Jumlah barang keluar harus lebih dari nol.");

  const item = await tx.item.findUnique({
    where: { id: line.itemId },
    select: { code: true, type: true, costPrice: true },
  });
  if (!item) throw new StockError(`Item #${line.itemId} tidak ditemukan.`);
  if (item.type !== "GOODS") throw new StockError(`Item ${item.code} bukan barang, tidak memiliki stok.`);

  await assertNotCounted(tx, { ...line, date: ctx.date, code: item.code });
  // Transaksi di antara transaksi lain butuh hitung ulang FIFO.
  const later = await tx.stockMovement.findFirst({
    where: { itemId: line.itemId, warehouseId: line.warehouseId, date: { gt: ctx.date } },
    select: { id: true },
  });
  if (later && (!ctx.replay || line.preferLayer))
    throw new StockError(
      `Item ${item.code}: sudah ada transaksi stok setelah tanggal ini; dokumen ini tidak bisa bertanggal mundur.`,
    );
  const replay = later ? await openReplay(tx, { ...line, date: ctx.date, code: item.code }) : null;

  // lapisan tertua dulu, dikunci barisnya
  const p = line.preferLayer;
  const preferred = p
    ? Prisma.sql`("refType" = ${p.refType} AND "refNo" = ${p.refNo}) DESC, ("unitCost" = ${p.unitCost.toFixed(6)}::numeric) DESC,`
    : Prisma.empty;
  const rows = replay
    ? []
    : await tx.$queryRaw<{ id: number; rem: string; cost: string }[]>`
    SELECT "id", "qtyRemaining"::text AS rem, "unitCost"::text AS cost
    FROM "StockLayer"
    WHERE "itemId" = ${line.itemId} AND "warehouseId" = ${line.warehouseId} AND "qtyRemaining" > 0
    ORDER BY ${preferred} "date", "id"
    FOR UPDATE`;

  const usages: { layerId: number | null; qty: Dec; unitCost: Dec }[] = [];
  let need = qty;
  let total = new D(0);
  for (const r of rows) {
    if (need.isZero()) break;
    const take = D.min(new D(r.rem), need);
    const cost = new D(r.cost);
    await tx.stockLayer.update({ where: { id: r.id }, data: { qtyRemaining: { decrement: take } } });
    usages.push({ layerId: r.id, qty: take, unitCost: cost });
    total = total.add(take.mul(cost));
    need = need.sub(take);
  }
  if (replay) {
    const r = replay.take(qty);
    if (r.short.gt(0) && !replay.mayGoMinus(ctx.refType))
      throw new StockError(`Item ${item.code}: stok pada tanggal itu tidak cukup.`);
    for (const s of r.slices) {
      usages.push({ layerId: s.layerId, qty: s.qty, unitCost: s.cost });
      total = total.add(s.qty.mul(s.cost));
    }
    need = r.short;
  }
  if (need.gt(0)) {
    const cost = round6(new D(item.costPrice));
    usages.push({ layerId: null, qty: need, unitCost: cost });
    total = total.add(need.mul(cost));
  }

  const totalCost = round2(total);
  const unitCost = round6(total.div(qty));
  const movement = await tx.stockMovement.create({
    data: {
      itemId: line.itemId,
      warehouseId: line.warehouseId,
      date: ctx.date,
      qty: qty.neg(),
      cost: unitCost,
      value: totalCost.neg(),
      refType: ctx.refType,
      refNo: ctx.refNo,
      docLineId: line.docLineId ?? null,
      stockLineId: line.stockLineId ?? null,
      usages: { create: usages.map((u) => ({ layerId: u.layerId, qty: u.qty, unitCost: u.unitCost })) },
    },
    include: { usages: true },
  });
  await tx.stockBalance.upsert({
    where: { itemId_warehouseId: { itemId: line.itemId, warehouseId: line.warehouseId } },
    update: { qty: { decrement: qty } },
    create: { itemId: line.itemId, warehouseId: line.warehouseId, qty: qty.neg() },
  });
  const recosts = replay ? await replay.finish(movement.usages.find((u) => u.layerId === null)) : [];
  return {
    itemId: line.itemId,
    warehouseId: line.warehouseId,
    movementId: movement.id,
    qty,
    totalCost,
    unitCost,
    shortageQty: need,
    recosts,
  };
}

/**
 * Posting satu dokumen barang keluar. Aman dipanggil ulang. Hasil `done` searah dengan `lines`.
 * Bila bertanggal mundur, selisih HPP transaksi sesudahnya dijurnal di sini; `totalCost` dijurnal pemanggil.
 */
export async function postStockOut(
  tx: Tx,
  input: DocInput & { lines: StockOutLine[] },
): Promise<{ alreadyPosted: boolean; done: StockOutDone[]; totalCost: Dec }> {
  if (!(await openDocument(tx, input, input.lines))) return { alreadyPosted: true, done: [], totalCost: new D(0) };
  const done: StockOutDone[] = [];
  // serial diperiksa lebih dulu: pesannya lebih jelas daripada kekurangan stok
  await serialsOut(tx, input, input.lines);
  for (const l of input.lines) done.push(await stockOut(tx, { ...input, replay: true }, l));
  await postAdjustmentJournal(tx, { ...input, adjustments: done.flatMap(recostLines) });
  return { alreadyPosted: false, done, totalCost: done.reduce((s, d) => s.add(d.totalCost), new D(0)) };
}

export type StockMismatch = { itemId: number; warehouseId: number; expected: string; actual: string };

/** StockBalance harus sama dengan jumlah StockMovement. Hasil kosong = konsisten. */
export async function verifyBalances(db: Pick<Tx, "$queryRaw">, itemIds?: number[]): Promise<StockMismatch[]> {
  const filter = itemIds && itemIds.length > 0 ? Prisma.sql`WHERE "itemId" IN (${Prisma.join(itemIds)})` : Prisma.empty;
  return db.$queryRaw<StockMismatch[]>`
    WITH m AS (
      SELECT "itemId", "warehouseId", SUM("qty") AS q FROM "StockMovement" ${filter} GROUP BY 1, 2
    ), b AS (
      SELECT "itemId", "warehouseId", "qty" FROM "StockBalance" ${filter}
    )
    SELECT COALESCE(m."itemId", b."itemId") AS "itemId",
           COALESCE(m."warehouseId", b."warehouseId") AS "warehouseId",
           COALESCE(m.q, 0)::text AS expected,
           COALESCE(b."qty", 0)::text AS actual
    FROM m FULL JOIN b ON b."itemId" = m."itemId" AND b."warehouseId" = m."warehouseId"
    WHERE COALESCE(m.q, 0) <> COALESCE(b."qty", 0)`;
}

/**
 * Jumlah sisa semua lapisan harus sama dengan max(saldo, 0), dan tiap lapisan 0 <= sisa <= qtyIn.
 * Hasil kosong = konsisten.
 */
export async function verifyLayers(db: Pick<Tx, "$queryRaw">, itemIds?: number[]): Promise<StockMismatch[]> {
  const filter = itemIds && itemIds.length > 0 ? Prisma.sql`WHERE "itemId" IN (${Prisma.join(itemIds)})` : Prisma.empty;
  return db.$queryRaw<StockMismatch[]>`
    WITH l AS (
      SELECT "itemId", "warehouseId", SUM("qtyRemaining") AS q,
             BOOL_OR("qtyRemaining" < 0 OR "qtyRemaining" > "qtyIn") AS rusak
      FROM "StockLayer" ${filter} GROUP BY 1, 2
    ), b AS (
      SELECT "itemId", "warehouseId", GREATEST("qty", 0) AS q FROM "StockBalance" ${filter}
    )
    SELECT COALESCE(l."itemId", b."itemId") AS "itemId",
           COALESCE(l."warehouseId", b."warehouseId") AS "warehouseId",
           COALESCE(b.q, 0)::text AS expected,
           CASE WHEN COALESCE(l.rusak, false) THEN 'sisa lapisan di luar batas' ELSE COALESCE(l.q, 0)::text END AS actual
    FROM l FULL JOIN b ON b."itemId" = l."itemId" AND b."warehouseId" = l."warehouseId"
    WHERE COALESCE(l.rusak, false) OR COALESCE(l.q, 0) <> COALESCE(b.q, 0)`;
}
