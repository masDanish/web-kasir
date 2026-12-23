// Stok opname (Modul 8). Stok sistem dicatat server saat jumlah fisik tiap barang disimpan, dan posting hanya menambahkan selisihnya.
// Karena itu penjualan yang terjadi setelah sebuah barang dihitung tidak merusak hasilnya.
import { Prisma } from "../../generated/prisma/client";
import { postJournal } from "../accounting/journal";
import { advisoryLock } from "../core/lock";
import { nextNumber } from "../core/numbering";
import { guardAccounts } from "../purchase/purchase";
import { lockSerials, serialsIn, serialsOut } from "./serial";
import { lockStock, openDocument, StockError, stockIn, stockOut } from "./stock";
import { checkStockItem, counterOf, lockStockDraft, ownWarehouse, STOCK_DOC, type StockCtx } from "./stock-doc";
import { itemAccounts, postAdjustmentJournal } from "./stock-journal";

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;
type Tx = Prisma.TransactionClient;
export const MAX_OPNAME_LINES = 500;

/** Selisih dalam satuan dasar: fisik - sistem. null = belum dihitung. */
export const opnameDiff = (l: {
  qty: Dec;
  conversion: Dec;
  systemQty: Dec | null;
  countedAt: Date | null;
}): Dec | null => (l.countedAt === null || l.systemQty === null ? null : l.qty.mul(l.conversion).sub(l.systemQty));

/** Nomor seri yang tidak ditemukan dan yang lebih, dibanding catatan sistem saat barang dihitung. */
export const serialDiff = (l: { serialNos: string[]; systemSerials: string[] }) => ({
  missing: l.systemSerials.filter((n) => !l.serialNos.includes(n)),
  extra: l.serialNos.filter((n) => !l.systemSerials.includes(n)),
});

/** Buka lembar opname untuk satu gudang. Tanggalnya waktu posting, jadi tidak bisa dipilih. */
export async function createOpname(
  tx: Tx,
  ctx: StockCtx,
  p: { clientKey: string; warehouseId: number; note: string | null },
): Promise<{ id: number; number: string }> {
  await advisoryLock(tx, `stok:${p.clientKey}`);
  const old = await tx.stockDocument.findUnique({
    where: { clientKey: p.clientKey },
    select: { id: true, number: true, type: true, branchId: true },
  });
  if (old) {
    if (old.type !== "OPNAME" || old.branchId !== ctx.branch.id)
      throw new StockError("Kunci dokumen sudah dipakai, muat ulang halaman.");
    return { id: old.id, number: old.number };
  }
  await ownWarehouse(tx, ctx.branch.id, p.warehouseId);
  const date = new Date();
  const number = await nextNumber(tx, ctx.branch, STOCK_DOC.OPNAME.numberCode, date);
  return tx.stockDocument.create({
    data: {
      number,
      type: "OPNAME",
      date,
      toWarehouseId: p.warehouseId,
      note: p.note,
      branchId: ctx.branch.id,
      userId: ctx.userId,
      clientKey: p.clientKey,
    },
    select: { id: true, number: true },
  });
}

/** Tambah satu barang yang belum dihitung. Satu item satu baris, supaya selisihnya tidak dihitung dua kali. */
export async function addOpnameItem(tx: Tx, ctx: StockCtx, id: number, itemUnitId: number): Promise<{ code: string }> {
  const doc = await lockStockDraft(tx, ctx, "OPNAME", id);
  const u = await tx.itemUnit.findUnique({ where: { id: itemUnitId }, include: { item: true } });
  if (!u) throw new StockError("Satuan item tidak ditemukan.");
  checkStockItem(u.item);
  // barang berseri selalu dihitung per satuan dasar
  const base = u.item.useSerial
    ? await tx.itemUnit.findFirst({ where: { itemId: u.itemId, conversion: 1 } })
    : { id: itemUnitId, conversion: u.conversion };
  if (!base) throw new StockError(`Item ${u.item.code} belum punya satuan dasar.`);
  if (doc.lines.some((l) => l.itemId === u.itemId))
    throw new StockError(`Item ${u.item.code} sudah ada di lembar ini.`);
  if (doc.lines.length >= MAX_OPNAME_LINES)
    throw new StockError(`Maksimal ${MAX_OPNAME_LINES} barang per lembar. Buat lembar baru untuk sisanya.`);
  await tx.stockDocumentLine.create({
    data: { stockDocumentId: id, itemId: u.itemId, itemUnitId: base.id, qty: 0, conversion: base.conversion },
  });
  return { code: u.item.code };
}

/** Muat barang yang tercatat punya stok (atau minus) di gudang ini, semua jenis atau satu jenis saja. */
export async function loadOpnameItems(
  tx: Tx,
  ctx: StockCtx,
  id: number,
  categoryId: number | null,
): Promise<{ added: number; left: number }> {
  const doc = await lockStockDraft(tx, ctx, "OPNAME", id);
  const where = {
    id: { notIn: doc.lines.map((l) => l.itemId) },
    active: true,
    type: "GOODS" as const,
    ...(categoryId ? { categoryId } : {}),
    balances: { some: { warehouseId: doc.toWarehouseId!, qty: { not: 0 } } },
    units: { some: { conversion: 1 } },
  };
  const total = await tx.item.count({ where });
  const items = await tx.item.findMany({
    where,
    orderBy: [{ name: "asc" }, { id: "asc" }],
    take: MAX_OPNAME_LINES - doc.lines.length,
    select: { id: true, units: { where: { conversion: 1 }, select: { id: true } } },
  });
  await tx.stockDocumentLine.createMany({
    data: items.map((i) => ({ stockDocumentId: id, itemId: i.id, itemUnitId: i.units[0].id, qty: 0, conversion: 1 })),
  });
  return { added: items.length, left: total - items.length };
}

export type Counted = { lineId: number; systemQty: string; diff: string; countedAt: string };
/**
 * Simpan jumlah fisik satu barang dan catat stok sistem saat itu juga, di bawah kunci stok yang sama dengan penjualan:
 * penjualan yang sedang disimpan selesai lebih dulu (ikut tercatat) atau menunggu (tidak mengubah selisih).
 * itemUnitId: satuan yang dipakai menghitung bila berbeda dari satuan baris.
 * serials: barang berseri dihitung dengan mendaftar nomor serinya; jumlahnya selalu sama dengan banyaknya nomor.
 */
export async function countOpnameLine(
  tx: Tx,
  ctx: StockCtx,
  id: number,
  lineId: number,
  qty: string,
  itemUnitId: number | null = null,
  serials: string[] = [],
): Promise<Counted> {
  const doc = await lockStockDraft(tx, ctx, "OPNAME", id);
  const line = doc.lines.find((l) => l.id === lineId);
  if (!line) throw new StockError("Baris tidak ditemukan, muat ulang halaman.");
  const unit = await tx.itemUnit.findFirst({
    where: { id: itemUnitId ?? line.itemUnitId, itemId: line.itemId },
    select: { id: true, conversion: true, item: { select: { code: true, useSerial: true } } },
  });
  if (!unit) throw new StockError("Satuan item tidak ditemukan.");
  const { useSerial } = unit.item;
  if (!useSerial && serials.length > 0) throw new StockError(`Item ${unit.item.code} tidak memakai nomor seri.`);
  if (useSerial && (!unit.conversion.eq(1) || !new D(qty).eq(serials.length)))
    throw new StockError(`Item ${unit.item.code}: isi nomor seri barang yang ada, satu per satuan dasar.`);
  const base = new D(qty).mul(unit.conversion);
  if (!base.eq(base.toDecimalPlaces(4)))
    throw new StockError(`Item ${unit.item.code}: jumlah dalam satuan dasar maksimal 4 desimal.`);
  const warehouseId = doc.toWarehouseId!;
  await lockStock(tx, [{ itemId: line.itemId, warehouseId }]);
  const countedAt = new Date();
  const systemQty =
    (await tx.stockBalance.findUnique({ where: { itemId_warehouseId: { itemId: line.itemId, warehouseId } } }))?.qty ??
    new D(0);
  let systemSerials: string[] = [];
  if (useSerial) {
    await lockSerials(tx, [line.itemId]);
    const known = await tx.itemSerial.findMany({
      where: { itemId: line.itemId, status: "IN_STOCK", OR: [{ warehouseId }, { serialNo: { in: serials } }] },
      select: { serialNo: true, warehouseId: true },
      orderBy: { serialNo: "asc" },
    });
    const elsewhere = known.find((s) => s.warehouseId !== warehouseId);
    if (elsewhere)
      throw new StockError(
        `Item ${unit.item.code}: nomor seri ${elsewhere.serialNo} tercatat di gudang lain. Pindahkan dengan Transfer dulu.`,
      );
    systemSerials = known.map((s) => s.serialNo);
  }
  await tx.stockDocumentLine.update({
    where: { id: lineId },
    data: {
      qty,
      itemUnitId: unit.id,
      conversion: unit.conversion,
      systemQty,
      countedAt,
      serialNos: serials,
      systemSerials,
    },
  });
  return {
    lineId,
    systemQty: systemQty.toString(),
    diff: base.sub(systemQty).toString(),
    countedAt: countedAt.toISOString(),
  };
}

/** Kosongkan hitungan satu barang supaya bisa dihitung ulang. */
export async function resetOpnameLine(tx: Tx, ctx: StockCtx, id: number, lineId: number): Promise<void> {
  await lockStockDraft(tx, ctx, "OPNAME", id);
  const r = await tx.stockDocumentLine.updateMany({
    where: { id: lineId, stockDocumentId: id },
    data: { qty: 0, systemQty: null, countedAt: null, serialNos: [], systemSerials: [] },
  });
  if (r.count === 0) throw new StockError("Baris tidak ditemukan, muat ulang halaman.");
}
export async function removeOpnameLine(tx: Tx, ctx: StockCtx, id: number, lineId: number): Promise<void> {
  await lockStockDraft(tx, ctx, "OPNAME", id);
  const r = await tx.stockDocumentLine.deleteMany({ where: { id: lineId, stockDocumentId: id } });
  if (r.count === 0) throw new StockError("Baris tidak ditemukan, muat ulang halaman.");
}

export type CountRow = { itemUnitId: number; qty: string };
/**
 * Isi banyak hitungan sekaligus dari berkas Excel. Barang yang belum ada di lembar ditambahkan; hitungan lama yang ikut
 * di berkas diganti. Semuanya dicatat terhadap stok sistem pada saat yang sama. Barang berseri diisi lewat layar.
 */
export async function countOpnameRows(tx: Tx, ctx: StockCtx, id: number, rows: CountRow[]): Promise<number> {
  const doc = await lockStockDraft(tx, ctx, "OPNAME", id);
  const warehouseId = doc.toWarehouseId!;
  const units = new Map(
    (
      await tx.itemUnit.findMany({
        where: { id: { in: rows.map((r) => r.itemUnitId) } },
        select: { id: true, itemId: true, conversion: true, item: true },
      })
    ).map((u) => [u.id, u]),
  );
  const counted = rows.map((r) => {
    const unit = units.get(r.itemUnitId);
    if (!unit) throw new StockError("Satuan item tidak ditemukan.");
    checkStockItem(unit.item);
    if (unit.item.useSerial)
      throw new StockError(`Item ${unit.item.code} memakai nomor seri, hitung lewat layar lembar opname.`);
    const base = new D(r.qty).mul(unit.conversion);
    if (!base.eq(base.toDecimalPlaces(4)))
      throw new StockError(`Item ${unit.item.code}: jumlah dalam satuan dasar maksimal 4 desimal.`);
    return { qty: r.qty, unit };
  });
  if (new Set(counted.map((c) => c.unit.itemId)).size !== counted.length)
    throw new StockError("Ada barang yang sama dua kali.");
  const old = new Map(doc.lines.map((l) => [l.itemId, l.id]));
  const total = doc.lines.length + counted.filter((c) => !old.has(c.unit.itemId)).length;
  if (total > MAX_OPNAME_LINES)
    throw new StockError(
      `Lembar ini akan berisi ${total} barang, maksimal ${MAX_OPNAME_LINES}. Bagi ke beberapa lembar.`,
    );
  await lockStock(
    tx,
    counted.map((c) => ({ itemId: c.unit.itemId, warehouseId })),
  );
  const countedAt = new Date();
  const stock = new Map(
    (await tx.stockBalance.findMany({ where: { warehouseId, itemId: { in: counted.map((c) => c.unit.itemId) } } })).map(
      (b) => [b.itemId, b.qty],
    ),
  );
  for (const { qty, unit } of counted) {
    const data = {
      qty,
      itemUnitId: unit.id,
      conversion: unit.conversion,
      systemQty: stock.get(unit.itemId) ?? new D(0),
      countedAt,
    };
    const lineId = old.get(unit.itemId);
    if (lineId === undefined)
      await tx.stockDocumentLine.create({ data: { ...data, stockDocumentId: id, itemId: unit.itemId } });
    else await tx.stockDocumentLine.update({ where: { id: lineId }, data });
  }
  return counted.length;
}

/**
 * Posting selisih semua barang yang sudah dihitung; barang yang belum dihitung dikeluarkan dari lembar.
 * Lebih: barang masuk dengan harga pokok master (Dr Persediaan, Kr Selisih opname). Kurang: barang keluar FIFO (jurnal sebaliknya).
 * counterAccountId: akun selisih pilihan pengguna, null = Setting Perkiraan.
 */
export async function postOpname(
  tx: Tx,
  ctx: StockCtx,
  id: number,
  counterAccountId: number | null = null,
): Promise<{ number: string; changed: number }> {
  const { branch } = ctx;
  guardAccounts({ counterAccountId });
  const doc = await lockStockDraft(tx, ctx, "OPNAME", id);
  const counted = doc.lines.filter((l) => l.countedAt !== null);
  if (counted.length === 0) throw new StockError("Belum ada barang yang dihitung.");
  const { id: warehouseId } = await ownWarehouse(tx, branch.id, doc.toWarehouseId!);
  const items = new Map(
    (await tx.item.findMany({ where: { id: { in: counted.map((l) => l.itemId) } } })).map((i) => [i.id, i]),
  );
  for (const l of counted) checkStockItem(items.get(l.itemId)!);

  await lockStock(
    tx,
    counted.map((l) => ({ itemId: l.itemId, warehouseId })),
  );
  const date = new Date(); // setelah kunci: pasti sesudah semua hitungan lain yang sudah tersimpan
  for (const l of counted) {
    // opname lain (atau pembatalannya) setelah barang ini dihitung sudah mengoreksi stoknya; selisih yang sama tidak boleh masuk dua kali
    const other = await tx.stockMovement.findFirst({
      where: { itemId: l.itemId, warehouseId, refType: { in: ["OPNAME", "OPNAME_VOID"] }, date: { gte: l.countedAt! } },
      select: { refNo: true },
    });
    if (other)
      throw new StockError(
        `Item ${items.get(l.itemId)!.code}: stoknya sudah dikoreksi opname ${other.refNo} setelah dihitung di sini. Hitung ulang barang ini.`,
      );
  }

  // barang berseri dikoreksi per nomor: yang hilang keluar dan yang lebih masuk, walau jumlahnya kebetulan sama.
  // Nomor yang sudah terjual atau masuk lagi sejak dihitung tidak dikoreksi dua kali.
  const serialLines = counted.filter((l) => items.get(l.itemId)!.useSerial);
  await lockSerials(
    tx,
    serialLines.map((l) => l.itemId),
  );
  const now = await tx.itemSerial.findMany({
    where: {
      status: "IN_STOCK",
      OR: serialLines.map((l) => {
        const { missing, extra } = serialDiff(l);
        return { itemId: l.itemId, serialNo: { in: [...missing, ...extra] } };
      }),
    },
    select: { itemId: true, serialNo: true, warehouseId: true },
  });
  const changed = counted.flatMap((l): (typeof l & { diff: Dec; serials?: string[] })[] => {
    if (!items.get(l.itemId)!.useSerial) return [{ ...l, diff: opnameDiff(l)! }].filter((x) => !x.diff.isZero());
    const at = (n: string) => now.find((s) => s.itemId === l.itemId && s.serialNo === n)?.warehouseId ?? null;
    const { missing, extra } = serialDiff(l);
    const lost = missing.filter((n) => at(n) === warehouseId);
    const found = extra.filter((n) => at(n) !== warehouseId); // yang sudah masuk gudang lain ditolak serialsIn
    return [
      { ...l, diff: new D(-lost.length), serials: lost },
      { ...l, diff: new D(found.length), serials: found },
    ].filter((x) => !x.diff.isZero());
  });
  if (changed.length > 0) {
    const ref = { branch, refType: "OPNAME", refNo: doc.number, date };
    if (
      !(await openDocument(
        tx,
        ref,
        changed.map((l) => ({ itemId: l.itemId, warehouseId })),
      ))
    )
      throw new StockError("Opname ini sudah diposting.");
    const moved = changed.map((l) => ({
      itemId: l.itemId,
      warehouseId,
      qty: l.diff.abs(),
      serials: l.serials,
      diff: l.diff,
    }));
    await serialsOut(
      tx,
      ref,
      moved.filter((l) => l.serials && l.diff.lt(0)),
    );
    await serialsIn(
      tx,
      ref,
      moved.filter((l) => l.serials && l.diff.gt(0)),
    );
    const acc = await itemAccounts(
      tx,
      branch.id,
      changed.map((l) => l.itemId),
    );
    const counter = await counterOf(tx, branch.id, counterAccountId, "OP_HPP");
    const journal: { accountId: number; debit?: Dec; credit?: Dec }[] = [];
    const adjustments: { itemId: number; amount: Dec }[] = [];
    for (const l of changed) {
      const { inventory } = acc.get(l.itemId)!;
      if (l.diff.gt(0)) {
        const r = await stockIn(tx, ref, {
          itemId: l.itemId,
          warehouseId,
          qty: l.diff,
          unitCost: items.get(l.itemId)!.costPrice,
          stockLineId: l.id,
        });
        journal.push({ accountId: inventory, debit: r.value }, { accountId: counter, credit: r.value });
        adjustments.push({ itemId: l.itemId, amount: r.adjustment });
      } else {
        const r = await stockOut(tx, ref, { itemId: l.itemId, warehouseId, qty: l.diff.neg(), stockLineId: l.id });
        journal.push({ accountId: inventory, credit: r.totalCost }, { accountId: counter, debit: r.totalCost });
      }
    }
    await postAdjustmentJournal(tx, { ...ref, adjustments });
    await postJournal(tx, { ...ref, note: `Stok opname ${doc.number}`, lines: journal });
  }
  await tx.stockDocumentLine.deleteMany({ where: { stockDocumentId: id, countedAt: null } });
  await tx.stockDocument.update({ where: { id }, data: { status: "POSTED", date, counterAccountId } });
  return { number: doc.number, changed: new Set(changed.map((l) => l.id)).size };
}

/**
 * Opname pindai satu barang (Opname Item: Scan opname dan simpan di iPOS): lembar satu barang dibuka, dihitung, dan
 * langsung diposting dalam satu transaksi, memakai aturan yang sama dengan lembar opname. Tanggalnya waktu simpan.
 * Kunci klien yang sama mengembalikan opname yang sudah tersimpan, jadi klik ganda tidak menghitung dua kali.
 */
export async function quickOpname(
  tx: Tx,
  ctx: StockCtx,
  p: {
    clientKey: string;
    warehouseId: number;
    itemUnitId: number;
    qty: string;
    serials?: string[];
    counterAccountId: number | null;
  },
): Promise<{ id: number; number: string; code: string; systemQty: string; diff: string }> {
  const doc = await createOpname(tx, ctx, {
    clientKey: p.clientKey,
    warehouseId: p.warehouseId,
    note: "Opname pindai",
  });
  const done = await tx.stockDocument.findUniqueOrThrow({
    where: { id: doc.id },
    select: { status: true, lines: { include: { item: { select: { code: true } } } } },
  });
  if (done.status !== "DRAFT") {
    const l = done.lines[0];
    const diff = l.qty.mul(l.conversion).sub(l.systemQty ?? 0);
    return { ...doc, code: l.item.code, systemQty: String(l.systemQty ?? 0), diff: diff.toString() };
  }
  const { code } = await addOpnameItem(tx, ctx, doc.id, p.itemUnitId);
  const line = await tx.stockDocumentLine.findFirstOrThrow({ where: { stockDocumentId: doc.id } });
  const counted = await countOpnameLine(tx, ctx, doc.id, line.id, p.qty, p.itemUnitId, p.serials ?? []);
  await postOpname(tx, ctx, doc.id, p.counterAccountId);
  return { ...doc, code, systemQty: counted.systemQty, diff: counted.diff };
}
