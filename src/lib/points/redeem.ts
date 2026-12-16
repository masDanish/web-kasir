// Hadiah dan tukar poin dengan barang. Barang keluar lewat FIFO seperti item keluar, poin berkurang, dalam SATU transaksi database.
// Aturan sementara (belum terverifikasi di iPOS): langsung berlaku tanpa draf dan dikoreksi dengan pembatalan; stok tidak boleh minus;
// biaya barang masuk akun Item keluar (IK_HPP).
import { Prisma } from "../../generated/prisma/client";
import { assertPeriodOpen, mappedAccounts, postJournal } from "../accounting/journal";
import { advisoryLock } from "../core/lock";
import { localDate } from "../core/dates";
import { nextNumber } from "../core/numbering";
import { readClientKey } from "../pos/pos-sale";
import { readSerials } from "../stock/serial";
import { lockStock, postStockOut } from "../stock/stock";
import { loadStockLines, ownWarehouse, requireStock, STOCK_DOC, voidStockDoc, type StockCtx } from "../stock/stock-doc";
import { itemAccounts } from "../stock/stock-journal";
import {
  inPeriod,
  lockPoints,
  MAX_POINTS,
  PointError,
  postPoints,
  readPointRule,
  readPoints,
  voidPoints,
} from "./points";

type Tx = Prisma.TransactionClient;
const TYPE = "POINT_REDEEM";
export const MAX_REWARD_LINES = 50;

const isId = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0 && v <= 2147483647;

/** Simpan hadiah. Satuan yang sudah terdaftar diganti jumlah poinnya. */
export async function saveReward(tx: Tx, p: { itemUnitId: number; points: number }): Promise<{ name: string }> {
  const unit = await tx.itemUnit.findUnique({ where: { id: p.itemUnitId }, include: { item: true, unit: true } });
  if (!unit) throw new PointError("Pilih barang dari daftar.");
  if (!unit.item.active) throw new PointError(`Item ${unit.item.code} nonaktif.`);
  if (unit.item.type !== "GOODS") throw new PointError("Hadiah harus barang yang punya stok.");
  const points = readPoints(p.points);
  await tx.pointReward.upsert({
    where: { itemUnitId: p.itemUnitId },
    update: { points, active: true },
    create: { itemUnitId: p.itemUnitId, points },
  });
  return { name: `${unit.item.name} (${unit.unit.name})` };
}

export type RedeemInput = {
  clientKey: string;
  customerId: number;
  warehouseId: number;
  note: string | null;
  expectedPoints: number; // jumlah poin yang dilihat petugas; bila hadiahnya berubah, ditolak
  lines: { itemUnitId: number; qty: number; serials: string[] }[];
};

export function parseRedeem(raw: unknown): RedeemInput {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  if (!isId(r.customerId)) throw new PointError("Pilih pelanggan.");
  if (!isId(r.warehouseId)) throw new PointError("Pilih gudang.");
  if (!Array.isArray(r.lines) || r.lines.length === 0) throw new PointError("Isi jumlah hadiah yang ditukar.");
  if (r.lines.length > MAX_REWARD_LINES)
    throw new PointError(`Maksimal ${MAX_REWARD_LINES} macam hadiah sekali tukar.`);
  const lines = r.lines.map((x: unknown, i) => {
    const l = (typeof x === "object" && x !== null ? x : {}) as Record<string, unknown>;
    if (!isId(l.itemUnitId)) throw new PointError("Hadiah tidak valid.");
    if (typeof l.qty !== "number" || !Number.isInteger(l.qty) || l.qty < 1 || l.qty > 10_000)
      throw new PointError("Jumlah hadiah harus bilangan bulat, 1 sampai 10.000.");
    return { itemUnitId: l.itemUnitId, qty: l.qty, serials: readSerials(l.serials, `Baris ${i + 1}`) };
  });
  if (new Set(lines.map((l) => l.itemUnitId)).size !== lines.length)
    throw new PointError("Hadiah yang sama diisi lebih dari sekali.");
  return {
    clientKey: readClientKey(r.clientKey),
    customerId: r.customerId,
    warehouseId: r.warehouseId,
    note: typeof r.note === "string" ? r.note.trim().slice(0, 200) || null : null,
    expectedPoints: readPoints(r.expectedPoints),
    lines,
  };
}

/** Tukar poin. Urutan kunci: kunci klien, poin pelanggan, stok, nomor. Aman dipanggil ulang. */
export async function postRedeem(
  tx: Tx,
  ctx: StockCtx,
  input: RedeemInput,
): Promise<{ id: number; number: string; points: number }> {
  const { branch, userId } = ctx;
  const rule = await readPointRule(tx);
  const today = localDate(new Date(), branch.timezone);
  await advisoryLock(tx, `tukar:${input.clientKey}`);
  const old = await tx.stockDocument.findUnique({ where: { clientKey: input.clientKey } });
  if (old) {
    if (old.type !== TYPE || old.branchId !== branch.id || old.userId !== userId || old.customerId !== input.customerId)
      throw new PointError("Kunci dokumen sudah dipakai, muat ulang halaman.");
    if (old.status === "VOID") throw new PointError("Penukaran ini sudah dibatalkan. Muat ulang halaman.");
    return { id: old.id, number: old.number, points: input.expectedPoints };
  }
  if (!inPeriod(today, rule.redeemFrom, rule.redeemTo))
    throw new PointError("Sekarang di luar masa tukar poin. Lihat Aturan Poin & Hadiah.");
  const customer = await tx.customer.findUnique({ where: { id: input.customerId }, select: { active: true } });
  if (!customer?.active) throw new PointError("Pelanggan tidak ditemukan atau nonaktif.");
  const { id: warehouseId } = await ownWarehouse(tx, branch.id, input.warehouseId);
  const rewards = await tx.pointReward.findMany({
    where: { itemUnitId: { in: input.lines.map((l) => l.itemUnitId) }, active: true },
  });
  const points = input.lines.reduce((s, l) => {
    const reward = rewards.find((r) => r.itemUnitId === l.itemUnitId);
    if (!reward) throw new PointError("Ada hadiah yang sudah tidak berlaku. Muat ulang halaman.");
    return s + reward.points * l.qty;
  }, 0);
  if (points > MAX_POINTS) throw new PointError("Jumlah poin terlalu besar.");
  if (points !== input.expectedPoints)
    throw new PointError(`Nilai hadiah berubah menjadi ${points.toLocaleString("id-ID")} poin. Muat ulang halaman.`);
  await lockPoints(tx, input.customerId, points);

  const loaded = await loadStockLines(
    tx,
    input.lines.map((l) => ({ itemUnitId: l.itemUnitId, qty: String(l.qty), cost: "0", serials: l.serials })),
  );
  await lockStock(
    tx,
    loaded.map((l) => ({ itemId: l.itemId, warehouseId })),
  );
  const date = new Date(); // setelah kunci stok, supaya tidak dianggap bertanggal mundur
  await assertPeriodOpen(tx, branch, date);
  await requireStock(tx, warehouseId, loaded);
  const number = await nextNumber(tx, branch, STOCK_DOC[TYPE].numberCode, date);
  const doc = await tx.stockDocument.create({
    data: {
      number,
      type: TYPE,
      status: "POSTED",
      date,
      note: input.note,
      fromWarehouseId: warehouseId,
      branchId: branch.id,
      userId,
      customerId: input.customerId,
      clientKey: input.clientKey,
    },
    select: { id: true },
  });
  const lineIds: number[] = [];
  for (const [i, l] of input.lines.entries()) {
    const { id } = await tx.stockDocumentLine.create({
      data: {
        stockDocumentId: doc.id,
        itemId: loaded[i].itemId,
        itemUnitId: l.itemUnitId,
        qty: l.qty,
        conversion: loaded[i].conversion,
        serialNos: l.serials,
      },
      select: { id: true },
    });
    lineIds.push(id);
  }
  const ref = { branch, refType: TYPE, refNo: number, date };
  const out = await postStockOut(tx, {
    ...ref,
    lines: loaded.map((l, i) => ({
      itemId: l.itemId,
      warehouseId,
      qty: l.baseQty,
      stockLineId: lineIds[i],
      serials: input.lines[i].serials,
    })),
  });
  const acc = await itemAccounts(
    tx,
    branch.id,
    loaded.map((l) => l.itemId),
  );
  const { IK_HPP } = await mappedAccounts(tx, branch.id, ["IK_HPP"] as const);
  await postJournal(tx, {
    ...ref,
    note: `Tukar poin ${number}`,
    lines: [
      ...out.done.map((d) => ({ accountId: acc.get(d.itemId)!.inventory, credit: d.totalCost })),
      { accountId: IK_HPP, debit: out.totalCost },
    ],
  });
  await postPoints(tx, { branch, userId, date, refNo: number }, { stockDocumentId: doc.id }, input.customerId, [
    { type: "REWARD", points: -points },
  ]);
  return { id: doc.id, number, points };
}

/** Batalkan penukaran: barang, jurnal, dan poin kembali. */
export async function voidRedeem(tx: Tx, ctx: StockCtx, id: number, reason: string): Promise<void> {
  await voidStockDoc(tx, ctx, TYPE, id, reason);
  const { number } = await tx.stockDocument.findUniqueOrThrow({ where: { id }, select: { number: true } });
  await voidPoints(
    tx,
    { branch: ctx.branch, userId: ctx.userId, date: new Date(), refNo: number },
    { stockDocumentId: id },
  );
}
