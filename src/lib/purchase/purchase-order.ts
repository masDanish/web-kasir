// Pesanan pembelian (PO). PO tidak mengubah stok dan tidak menimbulkan hutang. Aturan DP, tutup, dan batal ada di orders.ts.
import type { Prisma } from "../../generated/prisma/client";
import { assertPeriodOpen } from "../accounting/journal";
import { localDate, startOfLocalDay } from "../core/dates";
import { moveOrderDeposit, readDeposit, setOrderClosed, voidOrderDoc, type OrderSide, type OrderState } from "./orders";
import {
  deleteDraft,
  lockDraft,
  ORDER,
  PurchaseError,
  repriceDraft,
  saveDraft,
  type DraftInput,
  type MoneyInput,
  type PurchaseCtx,
} from "./purchase";

export { orderState, type Deposit, type OrderState } from "./orders";
type Tx = Prisma.TransactionClient;

export const ORDER_STATE_LABEL: Record<OrderState, string> = {
  DRAFT: "Draf",
  WAITING: "Menunggu barang",
  PARTIAL: "Diterima sebagian",
  DONE: "Selesai",
  CLOSED: "Ditutup",
  VOID: "Dibatalkan",
};
const SIDE: OrderSide = {
  payDirection: "OUT",
  cashKey: "PO_KAS",
  depositKey: "PO_DP",
  waiting: "menunggu barang",
  moved: "diterima",
  fail: (m) => new PurchaseError(m),
};

export const depositOf = (db: Tx, orderId: number) => readDeposit(db, SIDE, orderId);
export const lockOrder = (tx: Tx, ctx: PurchaseCtx, id: number) => lockDraft(tx, ctx, ORDER, id);

/** Tanggal kirim yang diminta ke supplier; boleh kosong, boleh sesudah hari ini, tidak boleh sebelum tanggal pesanan. */
function deliveryDateOf(text: string | null | undefined, date: Date, timezone: string): Date | null {
  if (!text) return null;
  const day = startOfLocalDay(text, timezone);
  if (!day) throw new PurchaseError("Tanggal kirim tidak valid.");
  if (text < localDate(date, timezone)) throw new PurchaseError("Tanggal kirim tidak boleh sebelum tanggal pesanan.");
  return day;
}

export function saveOrder(
  tx: Tx,
  ctx: PurchaseCtx,
  p: { id: number | null; clientKey: string; input: DraftInput; deliveryDate?: string | null },
) {
  return saveDraft(tx, ctx, ORDER, {
    ...p,
    extra: async (date) => ({ deliveryDate: deliveryDateOf(p.deliveryDate, date, ctx.branch.timezone) }),
    input: { ...p.input, lines: p.input.lines.map((l) => ({ ...l, sourceLineId: null })) },
  });
}

export const deleteOrder = (tx: Tx, ctx: PurchaseCtx, id: number) => deleteDraft(tx, ctx, ORDER, id);

/** Posting: pesanan dikirim ke supplier dan tidak bisa diubah lagi. Tanpa stok dan tanpa jurnal. */
export async function postOrder(tx: Tx, ctx: PurchaseCtx, id: number): Promise<void> {
  const doc = await lockOrder(tx, ctx, id);
  if (doc.status !== "DRAFT") throw new PurchaseError("Pesanan ini sudah diposting atau dibatalkan.");
  await assertPeriodOpen(tx, ctx.branch, doc.date);
  await repriceDraft(tx, ctx, doc);
  await tx.document.update({ where: { id }, data: { status: "POSTED" } });
}

/** Bayar DP ke supplier (PAY) atau terima kembali (RETURN). */
export async function moveDeposit(
  tx: Tx,
  ctx: PurchaseCtx,
  p: { id: number; kind: "PAY" | "RETURN"; money: MoneyInput; seenBalance: string },
) {
  return moveOrderDeposit(tx, ctx, SIDE, await lockOrder(tx, ctx, p.id), p);
}
export async function closeOrder(tx: Tx, ctx: PurchaseCtx, id: number, closed: boolean) {
  return setOrderClosed(tx, SIDE, await lockOrder(tx, ctx, id), closed);
}
export async function voidOrder(tx: Tx, ctx: PurchaseCtx, id: number, reason: string) {
  return voidOrderDoc(tx, ctx, SIDE, await lockOrder(tx, ctx, id), reason);
}
