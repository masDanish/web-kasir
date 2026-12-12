import { Prisma } from "../generated/prisma/client";
import { assertPeriodOpen, type BranchRef } from "./journal";
import { advisoryLock } from "./lock";
import { lockStock, openDocument, openShortageQty, StockError, stockIn, type DocInput } from "./stock";
import { postAdjustmentJournal } from "./stock-journal";

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;
type Tx = Prisma.TransactionClient;

const round2 = (v: Dec) => v.toDecimalPlaces(2, D.ROUND_HALF_UP);
const round6 = (v: Dec) => v.toDecimalPlaces(6, D.ROUND_HALF_UP);

type Ctx = { refType: string; refNo: string; date: Date };
type Source = { itemId: number; warehouseId: number; refType: string; refNo: string };

export type RestoreResult = {
  qty: Dec;
  /** Nilai pada biaya yang dicatat pengeluaran asal. Pemanggil menjurnalkan Dr Persediaan, Kr HPP sebesar ini. */
  provisionalValue: Dec;
  /** Selisih HPP bertanda (positif = HPP naik). Sudah dijurnalkan oleh fungsi posting/void di sini. */
  adjustment: Dec;
};

type Chunk =
  | { kind: "UNCOVERED"; usageId: number; qty: Dec; unitCost: Dec }
  | { kind: "COVERED"; usageId: number; qty: Dec; unitCost: Dec; actualTotal: Dec; coveredQty: Dec; movementDate: Date }
  | { kind: "LAYER"; usageId: number; layerId: number; qty: Dec; unitCost: Dec; layerDate: Date };

/**
 * Kembalikan barang dari pengeluaran sebuah dokumen asal, dengan biaya asal.
 * qty = null berarti semua yang belum dikembalikan.
 * - Pemakaian lapisan kembali ke lapisan asalnya; bila ada kekurangan stok minus yang menunggu, kembali sebagai lapisan baru berbiaya dan bertanggal sama (menutup kekurangan lebih dulu).
 * - Kekurangan yang belum tertutup hanya menaikkan saldo (kekurangannya hilang).
 * - Kekurangan yang sudah tertutup kembali sebagai lapisan berbiaya nyata.
 * Pemanggil wajib sudah memegang lockStock.
 */
async function restore(tx: Tx, ctx: Ctx, src: Source, qty: Dec | null, docLineId?: number): Promise<RestoreResult> {
  const usages = await tx.stockLayerUsage.findMany({
    where: { qty: { gt: 0 }, movement: { refType: src.refType, refNo: src.refNo, itemId: src.itemId, warehouseId: src.warehouseId, qty: { lt: 0 } } },
    include: { movement: { select: { date: true } } },
    orderBy: [{ movementId: "asc" }, { id: "asc" }],
  });
  if (usages.length === 0) throw new StockError(`Dokumen ${src.refNo} tidak memiliki pengeluaran untuk item ini.`);

  const children = await tx.stockLayerUsage.findMany({ where: { sourceUsageId: { in: usages.map((u) => u.id) } } });
  const returned = new Map<number, { unc: Dec; cov: Dec }>();
  for (const c of children) {
    const r = returned.get(c.sourceUsageId!) ?? { unc: new D(0), cov: new D(0) };
    if (c.layerId === null) r.unc = r.unc.add(c.qty.neg());
    else r.cov = r.cov.add(c.qty.neg());
    returned.set(c.sourceUsageId!, r);
  }
  const layerIds = [...new Set(usages.map((u) => u.layerId).filter((x): x is number => x !== null))];
  const layers = await tx.stockLayer.findMany({ where: { id: { in: layerIds } }, select: { id: true, date: true } });
  const layerDate = new Map(layers.map((l) => [l.id, l.date]));

  // pilih potongan yang dikembalikan, searah urutan pengeluaran asal
  const chunks: Chunk[] = [];
  let need = qty;
  const zero = new D(0);
  const takeOf = (avail: Dec) => (need === null ? avail : D.min(avail, need));
  const consume = (t: Dec) => { if (need !== null) need = need.sub(t); };
  for (const u of usages) {
    if (need !== null && need.isZero()) break;
    const ret = returned.get(u.id) ?? { unc: zero, cov: zero };
    if (u.layerId !== null) {
      const t = takeOf(D.max(u.qty.sub(ret.unc).sub(ret.cov), zero));
      if (t.gt(0)) { chunks.push({ kind: "LAYER", usageId: u.id, layerId: u.layerId, qty: t, unitCost: u.unitCost, layerDate: layerDate.get(u.layerId)! }); consume(t); }
    } else {
      const unc = D.max(u.qty.sub(u.coveredQty).sub(ret.unc), zero);
      const tu = takeOf(unc);
      if (tu.gt(0)) { chunks.push({ kind: "UNCOVERED", usageId: u.id, qty: tu, unitCost: u.unitCost }); consume(tu); }
      if (need === null || need.gt(0)) {
        const cov = D.max(u.coveredQty.sub(ret.cov), zero);
        const tc = takeOf(cov);
        if (tc.gt(0)) {
          chunks.push({ kind: "COVERED", usageId: u.id, qty: tc, unitCost: u.unitCost, actualTotal: u.coveredCost, coveredQty: u.coveredQty, movementDate: u.movement.date });
          consume(tc);
        }
      }
    }
  }
  if (need !== null && need.gt(0)) throw new StockError(`Jumlah retur melebihi yang terjual (kurang ${need.toFixed(4)}).`);
  if (chunks.length === 0) throw new StockError("Tidak ada barang yang bisa dikembalikan.");

  // kekurangan yang belum tertutup dinetralkan lebih dulu, supaya tidak ikut "ditutup" oleh barang yang kembali
  chunks.sort((a, b) => (a.kind === "UNCOVERED" ? 0 : 1) - (b.kind === "UNCOVERED" ? 0 : 1));

  let total = zero;
  let provisional = zero;
  let adjustment = zero;
  for (const c of chunks) {
    const provChunk = round2(c.qty.mul(c.unitCost));
    if (c.kind === "UNCOVERED") {
      await tx.stockMovement.create({
        data: {
          itemId: src.itemId, warehouseId: src.warehouseId, date: ctx.date, qty: c.qty, cost: round6(c.unitCost), value: provChunk,
          refType: ctx.refType, refNo: ctx.refNo, docLineId: docLineId ?? null,
          usages: { create: [{ layerId: null, qty: c.qty.neg(), unitCost: c.unitCost, sourceUsageId: c.usageId }] },
        },
      });
      await tx.stockBalance.upsert({
        where: { itemId_warehouseId: { itemId: src.itemId, warehouseId: src.warehouseId } },
        update: { qty: { increment: c.qty } },
        create: { itemId: src.itemId, warehouseId: src.warehouseId, qty: c.qty },
      });
      provisional = provisional.add(provChunk);
      continue;
    }
    // Pemakaian lapisan kembali ke lapisan ASALNYA bila tidak ada kekurangan yang menunggu ditutup
    // (supaya pembatalan barang masuk tetap bisa dilakukan sesudahnya). Bila ada kekurangan, jalur barang masuk
    // dipakai agar kekurangan itu tertutup lebih dulu.
    if (c.kind === "LAYER" && (await openShortageQty(tx, src.itemId, src.warehouseId)).isZero()) {
      await tx.stockLayer.update({ where: { id: c.layerId }, data: { qtyRemaining: { increment: c.qty } } });
      await tx.stockMovement.create({
        data: {
          itemId: src.itemId, warehouseId: src.warehouseId, date: ctx.date, qty: c.qty, cost: round6(c.unitCost), value: provChunk,
          refType: ctx.refType, refNo: ctx.refNo, docLineId: docLineId ?? null,
          usages: { create: [{ layerId: c.layerId, qty: c.qty.neg(), unitCost: c.unitCost, sourceUsageId: c.usageId }] },
        },
      });
      await tx.stockBalance.upsert({
        where: { itemId_warehouseId: { itemId: src.itemId, warehouseId: src.warehouseId } },
        update: { qty: { increment: c.qty } },
        create: { itemId: src.itemId, warehouseId: src.warehouseId, qty: c.qty },
      });
      provisional = provisional.add(provChunk);
      continue;
    }
    const unitCost = c.kind === "COVERED" ? round6(c.actualTotal.div(c.coveredQty)) : c.unitCost;
    const r = await stockIn(tx, ctx, {
      itemId: src.itemId, warehouseId: src.warehouseId, qty: c.qty, unitCost,
      layerDate: c.kind === "LAYER" ? c.layerDate : c.movementDate, docLineId,
    });
    await tx.stockLayerUsage.create({
      data: { movementId: r.movementId, layerId: r.layerId, qty: c.qty.neg(), unitCost, sourceUsageId: c.usageId },
    });
    provisional = provisional.add(provChunk);
    adjustment = adjustment.add(r.adjustment);
    if (c.kind === "COVERED") adjustment = adjustment.sub(r.value.sub(provChunk)); // biaya nyata lebih tinggi = HPP turun
  }
  total = chunks.reduce((s, c) => s.add(c.qty), zero);
  return { qty: total, provisionalValue: provisional, adjustment };
}

export type ReturnLine = {
  itemId: number;
  warehouseId: number;
  qty: Dec | string; // satuan dasar, > 0
  sourceRefType: string; // dokumen penjualan asal
  sourceRefNo: string;
  docLineId?: number;
};
export type ReturnDone = RestoreResult & { itemId: number; warehouseId: number };

/** Retur jual: barang kembali dengan biaya asal. Aman dipanggil ulang. Hasil `done` searah dengan `lines`. */
export async function postStockReturn(
  tx: Tx,
  input: DocInput & { lines: ReturnLine[] },
): Promise<{ alreadyPosted: boolean; done: ReturnDone[]; provisionalValue: Dec; adjustment: Dec }> {
  const zero = new D(0);
  if (!(await openDocument(tx, input, input.lines))) return { alreadyPosted: true, done: [], provisionalValue: zero, adjustment: zero };

  const done: ReturnDone[] = [];
  for (const l of input.lines) {
    const q = new D(l.qty);
    if (!q.gt(0)) throw new StockError("Jumlah retur harus lebih dari nol.");
    const r = await restore(tx, input, { itemId: l.itemId, warehouseId: l.warehouseId, refType: l.sourceRefType, refNo: l.sourceRefNo }, q, l.docLineId);
    done.push({ ...r, itemId: l.itemId, warehouseId: l.warehouseId });
  }
  await postAdjustmentJournal(tx, {
    branch: input.branch, date: input.date, refType: input.refType, refNo: input.refNo,
    adjustments: done.map((d) => ({ itemId: d.itemId, amount: d.adjustment })),
  });
  return {
    alreadyPosted: false,
    done,
    provisionalValue: done.reduce((s, d) => s.add(d.provisionalValue), zero),
    adjustment: done.reduce((s, d) => s.add(d.adjustment), zero),
  };
}

export type VoidResult = {
  alreadyVoided: boolean;
  /** Nilai pengeluaran yang dikembalikan pada biaya asal (sama dengan jurnal asal yang dibalik pemanggil). */
  restoredValue: Dec;
  adjustment: Dec;
};

/**
 * Batalkan efek stok sebuah dokumen (void). Aman dipanggil ulang.
 * - Barang masuk: lapisannya dicabut. Ditolak bila sudah terpakai atau menutup stok minus.
 * - Barang keluar: semua kembali dengan biaya asal.
 * - Ditolak untuk dokumen retur, dan untuk dokumen yang sebagian sudah diretur.
 * Jurnal utama dokumen dibalik pemanggil dengan reverseJournal di transaksi yang sama.
 */
export async function voidStock(
  tx: Tx,
  input: { branch: BranchRef; refType: string; refNo: string; date: Date },
): Promise<VoidResult> {
  const { branch, refType, refNo } = input;
  const zero = new D(0);
  await advisoryLock(tx, `posting:${refType}:${refNo}`);
  const posting = await tx.stockPosting.findUnique({ where: { refType_refNo: { refType, refNo } } });
  if (!posting) throw new StockError(`Dokumen ${refNo} belum diposting.`);
  if (posting.voidedAt) return { alreadyVoided: true, restoredValue: zero, adjustment: zero };
  await assertPeriodOpen(tx, branch, input.date);

  const movements = await tx.stockMovement.findMany({ where: { refType, refNo }, orderBy: { id: "desc" } });
  if (movements.length === 0) throw new StockError(`Dokumen ${refNo} tidak punya pergerakan stok.`);
  for (const m of movements) {
    const w = await tx.warehouse.findUnique({ where: { id: m.warehouseId }, select: { branchId: true, code: true } });
    if (!w || w.branchId !== branch.id) throw new StockError(`Gudang ${w?.code ?? m.warehouseId} bukan milik cabang ini.`);
  }
  await lockStock(tx, movements);

  const ids = movements.map((m) => m.id);
  const isReturnDoc = await tx.stockLayerUsage.count({ where: { movementId: { in: ids }, sourceUsageId: { not: null } } });
  if (isReturnDoc > 0) throw new StockError(`Dokumen ${refNo} adalah retur dan tidak bisa dibatalkan.`);
  const usageIds = (await tx.stockLayerUsage.findMany({ where: { movementId: { in: ids } }, select: { id: true } })).map((u) => u.id);
  const hasReturns = usageIds.length > 0 && (await tx.stockLayerUsage.count({ where: { sourceUsageId: { in: usageIds } } })) > 0;
  if (hasReturns) throw new StockError(`Dokumen ${refNo} sudah memiliki retur, batalkan retur lebih dulu.`);

  const ctx: Ctx = { refType: `${refType}_VOID`, refNo, date: input.date };
  const adjustments = new Map<number, Dec>();
  let restoredValue = zero;
  let adjustment = zero;

  // barang keluar: per (item, gudang) sekali
  const outPairs = new Map<string, Source>();
  for (const m of movements) {
    if (m.qty.isNegative()) outPairs.set(`${m.itemId}:${m.warehouseId}`, { itemId: m.itemId, warehouseId: m.warehouseId, refType, refNo });
  }
  for (const src of outPairs.values()) {
    const r = await restore(tx, ctx, src, null);
    restoredValue = restoredValue.add(r.provisionalValue);
    adjustment = adjustment.add(r.adjustment);
    adjustments.set(src.itemId, (adjustments.get(src.itemId) ?? zero).add(r.adjustment));
  }

  // barang masuk: cabut lapisan yang masih utuh
  const inPairs = new Map<string, Source>();
  for (const m of movements) {
    if (m.qty.gt(0)) inPairs.set(`${m.itemId}:${m.warehouseId}`, { itemId: m.itemId, warehouseId: m.warehouseId, refType, refNo });
  }
  for (const src of inPairs.values()) {
    const layers = await tx.stockLayer.findMany({
      where: { refType, refNo, itemId: src.itemId, warehouseId: src.warehouseId },
      orderBy: { id: "desc" },
    });
    for (const l of layers) {
      if (!l.qtyRemaining.eq(l.qtyIn)) {
        const item = await tx.item.findUniqueOrThrow({ where: { id: src.itemId }, select: { code: true } });
        throw new StockError(`Item ${item.code}: barang dari dokumen ${refNo} sudah terpakai atau menutup stok minus; batalkan transaksi yang memakainya lebih dulu.`);
      }
      await tx.stockLayer.update({ where: { id: l.id }, data: { qtyRemaining: 0 } });
      await tx.stockMovement.create({
        data: {
          itemId: src.itemId, warehouseId: src.warehouseId, date: input.date, qty: l.qtyIn.neg(), cost: l.unitCost,
          value: round2(l.qtyIn.mul(l.unitCost)).neg(), refType: ctx.refType, refNo,
          usages: { create: [{ layerId: l.id, qty: l.qtyIn, unitCost: l.unitCost }] },
        },
      });
      await tx.stockBalance.update({
        where: { itemId_warehouseId: { itemId: src.itemId, warehouseId: src.warehouseId } },
        data: { qty: { decrement: l.qtyIn } },
      });
    }
  }

  await tx.stockPosting.update({ where: { refType_refNo: { refType, refNo } }, data: { voidedAt: new Date() } });
  await postAdjustmentJournal(tx, {
    branch, date: input.date, refType: ctx.refType, refNo,
    adjustments: [...adjustments].map(([itemId, amount]) => ({ itemId, amount })),
  });
  return { alreadyVoided: false, restoredValue, adjustment };
}