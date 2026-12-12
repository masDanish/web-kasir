// Pesanan pembelian (PO) dan uang mukanya (DP). PO tidak mengubah stok dan tidak menimbulkan hutang.
// Aturan sementara (belum terverifikasi di iPOS): DP boleh beberapa kali sampai sebesar total PO;
// sisa DP harus dikembalikan sebelum PO ditutup atau dibatalkan.
import { Prisma } from "../generated/prisma/client";
import { assertPeriodOpen, mappedAccounts, postJournal } from "./journal";
import { advisoryLock } from "./lock";
import { nextNumber } from "./numbering";
import {
  documentDate, draftData, lockDocument, moneyAccount, priceDraft, PurchaseError, storedDraft,
  type DraftInput, type MoneyInput, type PurchaseCtx,
} from "./purchase";

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;
type Tx = Prisma.TransactionClient;

export type OrderState = "DRAFT" | "WAITING" | "PARTIAL" | "DONE" | "CLOSED" | "VOID";
export const ORDER_STATE_LABEL: Record<OrderState, string> = {
  DRAFT: "Draf", WAITING: "Menunggu barang", PARTIAL: "Diterima sebagian", DONE: "Selesai", CLOSED: "Ditutup", VOID: "Dibatalkan",
};

/** Status pesanan dihitung dari jumlah diterima, tidak disimpan. */
export function orderState(doc: { status: string; closedAt: Date | null; lines: { qty: Dec; fulfilledQty: Dec }[] }): OrderState {
  if (doc.status === "VOID") return "VOID";
  if (doc.status === "DRAFT") return "DRAFT";
  if (doc.lines.every((l) => l.fulfilledQty.gte(l.qty))) return "DONE";
  if (doc.closedAt) return "CLOSED";
  return doc.lines.some((l) => l.fulfilledQty.gt(0)) ? "PARTIAL" : "WAITING";
}

export type Deposit = { paid: Dec; returned: Dec; used: Dec; balance: Dec };

/** DP sebuah pesanan. Hanya pemakaian di faktur POSTED yang dihitung, jadi faktur yang batal melepas DP-nya. */
export async function depositOf(db: Tx, orderId: number): Promise<Deposit> {
  const zero = new D(0);
  const [allocations, usages] = await Promise.all([
    db.paymentAllocation.findMany({ where: { documentId: orderId }, select: { amount: true, payment: { select: { direction: true } } } }),
    db.depositUsage.findMany({ where: { orderDocumentId: orderId, invoiceDocument: { status: "POSTED" } }, select: { amount: true } }),
  ]);
  const sum = (dir: "IN" | "OUT") => allocations.filter((a) => a.payment.direction === dir).reduce((s, a) => s.add(a.amount), zero);
  const paid = sum("OUT");
  const returned = sum("IN");
  const used = usages.reduce((s, u) => s.add(u.amount), zero);
  return { paid, returned, used, balance: paid.sub(returned).sub(used) };
}

/** Kunci pesanan lalu baca isinya; keadaan selalu dibaca setelah kunci didapat. */
export async function lockOrder(tx: Tx, ctx: PurchaseCtx, id: number) {
  await lockDocument(tx, id);
  const doc = await tx.document.findFirst({
    where: { id, type: "PURCHASE_ORDER", branchId: ctx.branch.id },
    include: { lines: { orderBy: { lineNo: "asc" } } },
  });
  if (!doc) throw new PurchaseError("Pesanan tidak ditemukan.");
  return doc;
}

/** Simpan draf. id null = pesanan baru; kunci yang sama tidak membuat pesanan kedua. */
export async function saveOrder(tx: Tx, ctx: PurchaseCtx, p: { id: number | null; clientKey: string; input: DraftInput }): Promise<{ id: number; number: string }> {
  const { branch, userId } = ctx;
  if (p.id === null) {
    await advisoryLock(tx, `beli:${p.clientKey}`);
    const twin = await tx.document.findUnique({ where: { clientKey: p.clientKey }, select: { id: true, number: true, type: true, branchId: true, userId: true } });
    if (twin) {
      if (twin.type !== "PURCHASE_ORDER" || twin.branchId !== branch.id || twin.userId !== userId) throw new PurchaseError("Kunci dokumen sudah dipakai, muat ulang halaman.");
      return { id: twin.id, number: twin.number };
    }
  } else {
    const doc = await lockOrder(tx, ctx, p.id);
    if (doc.status !== "DRAFT") throw new PurchaseError("Hanya pesanan draf yang bisa diubah.");
  }
  const input = { ...p.input, lines: p.input.lines.map((l) => ({ ...l, sourceLineId: null })) };
  const date = documentDate(input.date, branch.timezone);
  const { head, lines } = draftData(input, await priceDraft(tx, ctx, input), date);
  if (p.id !== null) {
    await tx.documentLine.deleteMany({ where: { documentId: p.id } });
    return tx.document.update({ where: { id: p.id }, data: { ...head, lines: { create: lines } }, select: { id: true, number: true } });
  }
  const number = await nextNumber(tx, branch, "OB", date);
  return tx.document.create({
    data: { ...head, number, type: "PURCHASE_ORDER", status: "DRAFT", branchId: branch.id, userId, clientKey: p.clientKey, lines: { create: lines } },
    select: { id: true, number: true },
  });
}

export async function deleteOrder(tx: Tx, ctx: PurchaseCtx, id: number): Promise<void> {
  const doc = await lockOrder(tx, ctx, id);
  if (doc.status !== "DRAFT") throw new PurchaseError("Pesanan yang sudah diposting tidak bisa dihapus. Batalkan atau tutup pesanannya.");
  await tx.documentLine.deleteMany({ where: { documentId: id } });
  await tx.document.delete({ where: { id } });
}

/** Posting: pesanan dikirim ke supplier dan tidak bisa diubah lagi. Tanpa stok dan tanpa jurnal. */
export async function postOrder(tx: Tx, ctx: PurchaseCtx, id: number): Promise<void> {
  const doc = await lockOrder(tx, ctx, id);
  if (doc.status !== "DRAFT") throw new PurchaseError("Pesanan ini sudah diposting atau dibatalkan.");
  await assertPeriodOpen(tx, ctx.branch, doc.date);
  // item, satuan, atau supplier bisa berubah sejak draf disimpan
  const priced = await priceDraft(tx, ctx, storedDraft(doc, ctx.branch.timezone));
  for (const [i, l] of doc.lines.entries()) {
    if (!priced.items[i].conversion.eq(l.conversion)) throw new PurchaseError(`Item ${priced.items[i].code}: isi satuan berubah sejak draf disimpan. Simpan ulang drafnya.`);
  }
  if (!priced.total.eq(doc.total)) throw new PurchaseError("Total berubah sejak draf disimpan. Simpan ulang drafnya.");
  await tx.document.update({ where: { id }, data: { status: "POSTED" } });
}

/**
 * Bayar DP (PAY) atau terima kembali dari supplier (RETURN).
 * seenBalance = sisa DP yang dilihat pengguna: klik kedua membawa angka lama, jadi ditolak, bukan membayar dua kali.
 */
export async function moveDeposit(
  tx: Tx,
  ctx: PurchaseCtx,
  p: { id: number; kind: "PAY" | "RETURN"; money: MoneyInput; seenBalance: string },
): Promise<{ paymentId: number; number: string; balance: Dec }> {
  const { branch, userId } = ctx;
  const doc = await lockOrder(tx, ctx, p.id);
  if (doc.status !== "POSTED") throw new PurchaseError("DP hanya untuk pesanan yang sudah diposting.");
  const dp = await depositOf(tx, doc.id);
  if (!dp.balance.eq(p.seenBalance)) throw new PurchaseError("DP pesanan ini baru saja berubah. Muat ulang halaman, lalu periksa lagi.");
  const amount = new D(p.money.amount);
  const pay = p.kind === "PAY";
  if (pay) {
    const state = orderState(doc);
    if (state === "DONE" || state === "CLOSED") throw new PurchaseError("Pesanan ini sudah selesai atau ditutup.");
    const room = doc.total.sub(dp.paid.sub(dp.returned));
    if (amount.gt(room)) throw new PurchaseError(`DP melebihi total pesanan. Paling banyak ${room.toFixed(2)}.`);
  } else if (amount.gt(dp.balance)) {
    throw new PurchaseError(`Sisa DP hanya ${dp.balance.toFixed(2)}.`);
  }

  const { PO_DP } = await mappedAccounts(tx, branch.id, ["PO_DP"] as const);
  const money = await moneyAccount(tx, p.money, async () => (await mappedAccounts(tx, branch.id, ["PO_KAS"] as const)).PO_KAS);
  if (money === PO_DP) throw new PurchaseError("Akun kas atau bank sama dengan akun uang muka. Perbaiki Setting Perkiraan.");
  const n = await tx.paymentAllocation.count({ where: { documentId: doc.id, payment: { direction: pay ? "OUT" : "IN" } } });
  const number = `${doc.number}-${pay ? "DP" : "DK"}${n + 1}`;
  const date = new Date();
  const payment = await tx.payment.create({
    data: {
      number, date, direction: pay ? "OUT" : "IN", method: p.money.method, amount, bankId: p.money.bankId, reference: p.money.reference,
      supplierId: doc.supplierId, branchId: branch.id, userId, allocations: { create: { documentId: doc.id, amount } },
    },
    select: { id: true },
  });
  await postJournal(tx, {
    branch, date, refType: pay ? "PO_DP" : "PO_DP_RETURN", refNo: number, note: `${pay ? "DP" : "Pengembalian DP"} pesanan ${doc.number}`,
    lines: pay ? [{ accountId: PO_DP, debit: amount }, { accountId: money, credit: amount }] : [{ accountId: money, debit: amount }, { accountId: PO_DP, credit: amount }],
  });
  return { paymentId: payment.id, number, balance: pay ? dp.balance.add(amount) : dp.balance.sub(amount) };
}

async function assertNoDeposit(tx: Tx, id: number, action: string) {
  const { balance } = await depositOf(tx, id);
  if (balance.gt(0)) throw new PurchaseError(`Masih ada sisa DP ${balance.toFixed(2)}. Catat pengembaliannya sebelum ${action} pesanan.`);
}

/** Tutup pesanan yang sisanya tidak akan dikirim, atau buka lagi. */
export async function closeOrder(tx: Tx, ctx: PurchaseCtx, id: number, closed: boolean): Promise<void> {
  const doc = await lockOrder(tx, ctx, id);
  const state = orderState(doc);
  if (!closed) {
    if (state !== "CLOSED") throw new PurchaseError("Pesanan ini tidak sedang ditutup.");
  } else {
    if (state !== "PARTIAL" && state !== "WAITING") throw new PurchaseError("Hanya pesanan yang masih menunggu barang yang bisa ditutup.");
    await assertNoDeposit(tx, id, "menutup");
  }
  await tx.document.update({ where: { id }, data: { closedAt: closed ? new Date() : null } });
}

/** Batalkan pesanan yang belum diterima sama sekali. */
export async function voidOrder(tx: Tx, ctx: PurchaseCtx, id: number, reason: string): Promise<void> {
  const doc = await lockOrder(tx, ctx, id);
  if (doc.status === "DRAFT") throw new PurchaseError("Pesanan draf cukup dihapus.");
  if (doc.status === "VOID") throw new PurchaseError("Pesanan ini sudah dibatalkan.");
  if (doc.lines.some((l) => l.fulfilledQty.gt(0))) throw new PurchaseError("Sebagian barang sudah diterima. Batalkan fakturnya dulu, atau tutup pesanannya.");
  await assertNoDeposit(tx, id, "membatalkan");
  await tx.document.update({ where: { id }, data: { status: "VOID", voidedAt: new Date(), voidedById: ctx.userId, voidReason: reason } });
}
