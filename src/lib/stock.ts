import { Prisma } from "../generated/prisma/client";
import { assertPeriodOpen, type BranchRef } from "./journal";
import { advisoryLock } from "./lock";

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;
type Tx = Prisma.TransactionClient;

/** Kesalahan yang aman ditampilkan ke pengguna. */
export class StockError extends Error {}

const round2 = (v: Dec) => v.toDecimalPlaces(2, D.ROUND_HALF_UP);
const round6 = (v: Dec) => v.toDecimalPlaces(6, D.ROUND_HALF_UP);

export type StockInLine = {
  itemId: number;
  warehouseId: number;
  qty: Dec | string; // satuan dasar, > 0
  unitCost: Dec | string; // per satuan dasar, >= 0
  layerDate?: Date; // tanggal lapisan; bawaan = tanggal dokumen (transfer memakai tanggal lapisan asal)
  docLineId?: number;
  stockLineId?: number;
};
export type StockInDone = { itemId: number; warehouseId: number; movementId: number; layerId: number; value: Dec };

/** Kunci per (item, gudang), selalu urut agar dua transaksi tidak saling menunggu (deadlock). */
export async function lockStock(tx: Tx, pairs: { itemId: number; warehouseId: number }[]): Promise<void> {
  const keys = [...new Set(pairs.map((p) => `${String(p.itemId).padStart(10, "0")}:${String(p.warehouseId).padStart(10, "0")}`))].sort();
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
export async function stockIn(
  tx: Tx,
  ctx: { refType: string; refNo: string; date: Date },
  line: StockInLine,
): Promise<StockInDone> {
  const qty = new D(line.qty);
  const unitCost = round6(new D(line.unitCost));
  if (!qty.gt(0)) throw new StockError("Jumlah barang masuk harus lebih dari nol.");
  if (unitCost.isNegative()) throw new StockError("Harga pokok tidak boleh negatif.");

  const item = await tx.item.findUnique({ where: { id: line.itemId }, select: { code: true, type: true } });
  if (!item) throw new StockError(`Item #${line.itemId} tidak ditemukan.`);
  if (item.type !== "GOODS") throw new StockError(`Item ${item.code} bukan barang, tidak memiliki stok.`);

  // SEMENTARA sampai Tugas 5: kekurangan stok minus belum bisa ditutup, jadi jangan buat lapisan yang salah.
  const sisa = await tx.$queryRaw<{ n: string }[]>`
    SELECT COALESCE(SUM(u."qty" - u."coveredQty"), 0)::text AS n
    FROM "StockLayerUsage" u JOIN "StockMovement" m ON m."id" = u."movementId"
    WHERE u."layerId" IS NULL AND m."itemId" = ${line.itemId} AND m."warehouseId" = ${line.warehouseId}`;
  if (new D(sisa[0].n).gt(0)) {
    throw new StockError(`Item ${item.code} masih punya kekurangan stok minus; penutupannya belum tersedia.`);
  }

  // SEMENTARA sampai Tugas 11: tanggal mundur di bawah pengeluaran yang sudah ada butuh hitung ulang FIFO.
  const later = await tx.stockMovement.findFirst({
    where: { itemId: line.itemId, warehouseId: line.warehouseId, qty: { lt: 0 }, date: { gt: ctx.date } },
    select: { id: true },
  });
  if (later) throw new StockError(`Item ${item.code}: sudah ada pengeluaran setelah tanggal ini; hitung ulang FIFO belum tersedia.`);

  const layer = await tx.stockLayer.create({
    data: {
      itemId: line.itemId,
      warehouseId: line.warehouseId,
      date: line.layerDate ?? ctx.date,
      qtyIn: qty,
      qtyRemaining: qty,
      unitCost,
      refType: ctx.refType,
      refNo: ctx.refNo,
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
  return { itemId: line.itemId, warehouseId: line.warehouseId, movementId: movement.id, layerId: layer.id, value };
}

/** Posting satu dokumen barang masuk. Aman dipanggil ulang: kedua kalinya tidak mengubah apa pun. */
export async function postStockIn(
  tx: Tx,
  input: { branch: BranchRef; refType: string; refNo: string; date: Date; lines: StockInLine[] },
): Promise<{ alreadyPosted: boolean; done: StockInDone[]; totalValue: Dec }> {
  const { branch, refType, refNo, date } = input;
  if (input.lines.length === 0) throw new StockError("Dokumen tidak punya baris.");

  if (!(await beginPosting(tx, refType, refNo))) {
    return { alreadyPosted: true, done: [], totalValue: new D(0) };
  }
  await assertPeriodOpen(tx, branch, date);

  const gudang = await tx.warehouse.findMany({ where: { id: { in: input.lines.map((l) => l.warehouseId) } } });
  const byId = new Map(gudang.map((w) => [w.id, w]));
  for (const l of input.lines) {
    const w = byId.get(l.warehouseId);
    if (!w) throw new StockError(`Gudang #${l.warehouseId} tidak ditemukan.`);
    if (w.branchId !== branch.id) throw new StockError(`Gudang ${w.code} bukan milik cabang ini.`);
  }

  await lockStock(tx, input.lines);
  const done: StockInDone[] = [];
  for (const l of input.lines) done.push(await stockIn(tx, { refType, refNo, date }, l));
  return { alreadyPosted: false, done, totalValue: done.reduce((s, d) => s.add(d.value), new D(0)) };
}

export type StockMismatch = { itemId: number; warehouseId: number; expected: string; actual: string };

/** StockBalance harus sama dengan jumlah StockMovement. Hasil kosong = konsisten. */
export async function verifyBalances(
  db: Pick<Tx, "$queryRaw">,
  itemIds?: number[],
): Promise<StockMismatch[]> {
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
export async function verifyLayers(
  db: Pick<Tx, "$queryRaw">,
  itemIds?: number[],
): Promise<StockMismatch[]> {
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