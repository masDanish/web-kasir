// Pesanan jual, yang juga bisa dicetak sebagai penawaran harga. Pesanan tidak mengurangi stok, tidak menimbulkan piutang,
// dan tidak memakai limit kredit. Aturan DP, tutup, dan batal sama dengan pesanan beli (orders.ts).
import type { Prisma } from "../../generated/prisma/client";
import { assertPeriodOpen } from "../accounting/journal";
import {
  deliveryDateOf,
  moveOrderDeposit,
  readDeposit,
  setOrderClosed,
  voidOrderDoc,
  type OrderSide,
  type OrderState,
} from "../purchase/orders";
import type { MoneyInput } from "../purchase/purchase";
import {
  deleteSalesDraft,
  lockSales,
  SALES_ORDER,
  SalesError,
  saveSalesDraft,
  settleSalesDraft,
  type SalesCtx,
  type SalesDraftInput,
} from "./sales";

type Tx = Prisma.TransactionClient;

export const SALES_ORDER_STATE_LABEL: Record<OrderState, string> = {
  DRAFT: "Draf",
  WAITING: "Menunggu pengiriman",
  PARTIAL: "Dikirim sebagian",
  DONE: "Selesai",
  CLOSED: "Ditutup",
  VOID: "Dibatalkan",
};
const SIDE: OrderSide = {
  payDirection: "IN",
  cashKey: "SO_KAS",
  depositKey: "SO_DP",
  waiting: "menunggu pengiriman",
  moved: "dikirim",
  fail: (m) => new SalesError(m),
};

export const salesDepositOf = (db: Tx, orderId: number) => readDeposit(db, SIDE, orderId);
export const lockSalesOrder = (tx: Tx, ctx: SalesCtx, id: number) => lockSales(tx, ctx, SALES_ORDER, id);

export function saveSalesOrder(
  tx: Tx,
  ctx: SalesCtx,
  p: { id: number | null; clientKey: string; input: SalesDraftInput; deliveryDate?: string | null },
) {
  return saveSalesDraft(tx, ctx, SALES_ORDER, {
    ...p,
    extra: async (date) => ({ deliveryDate: deliveryDateOf(SIDE, p.deliveryDate, date, ctx.branch.timezone) }),
    input: { ...p.input, lines: p.input.lines.map((l) => ({ ...l, sourceLineId: null })) },
  });
}

export const deleteSalesOrder = (tx: Tx, ctx: SalesCtx, id: number) => deleteSalesDraft(tx, ctx, SALES_ORDER, id);

/** Posting: harga dan diskon terkunci untuk semua pengiriman. Tanpa stok dan tanpa jurnal. */
export async function postSalesOrder(tx: Tx, ctx: SalesCtx, id: number): Promise<void> {
  const doc = await lockSalesOrder(tx, ctx, id);
  if (doc.status !== "DRAFT") throw new SalesError("Pesanan ini sudah diposting atau dibatalkan.");
  await assertPeriodOpen(tx, ctx.branch, doc.date);
  await settleSalesDraft(tx, ctx, SALES_ORDER, doc);
  await tx.document.update({ where: { id }, data: { status: "POSTED" } });
}

/** Terima DP dari pelanggan (PAY) atau kembalikan (RETURN). */
export async function moveSalesDeposit(
  tx: Tx,
  ctx: SalesCtx,
  p: { id: number; kind: "PAY" | "RETURN"; money: MoneyInput; seenBalance: string },
) {
  return moveOrderDeposit(tx, ctx, SIDE, await lockSalesOrder(tx, ctx, p.id), p);
}
export async function closeSalesOrder(tx: Tx, ctx: SalesCtx, id: number, closed: boolean) {
  return setOrderClosed(tx, SIDE, await lockSalesOrder(tx, ctx, id), closed);
}
export async function voidSalesOrder(tx: Tx, ctx: SalesCtx, id: number, reason: string) {
  return voidOrderDoc(tx, ctx, SIDE, await lockSalesOrder(tx, ctx, id), reason);
}
