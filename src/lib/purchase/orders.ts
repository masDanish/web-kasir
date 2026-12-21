// Bagian yang sama antara pesanan beli dan pesanan jual: status, uang muka (DP), tutup, dan batal.
// Aturan sementara (belum terverifikasi di iPOS): DP boleh beberapa kali sampai sebesar total pesanan;
// sisa DP harus dikembalikan sebelum pesanan ditutup atau dibatalkan.
// Semua fungsi yang mengubah data menerima pesanan yang SUDAH dikunci pemanggil.
import { Prisma, type PayDirection } from "../../generated/prisma/client";
import { assertVoidable, mappedAccounts, postJournal, type BranchRef } from "../accounting/journal";
import { localDate, startOfLocalDay } from "../core/dates";
import { moneyAccount, type MoneyInput } from "./purchase";

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;
type Tx = Prisma.TransactionClient;
type Ctx = { branch: BranchRef; userId: number };
export type OrderDoc = Prisma.DocumentGetPayload<{ include: { lines: true } }>;

export type OrderState = "DRAFT" | "WAITING" | "PARTIAL" | "DONE" | "CLOSED" | "VOID";

/** Status pesanan dihitung dari jumlah diterima atau dikirim, tidak disimpan. */
export function orderState(doc: {
  status: string;
  closedAt: Date | null;
  lines: { qty: Dec; fulfilledQty: Dec }[];
}): OrderState {
  if (doc.status === "VOID") return "VOID";
  if (doc.status === "DRAFT") return "DRAFT";
  if (doc.lines.every((l) => l.fulfilledQty.gte(l.qty))) return "DONE";
  if (doc.closedAt) return "CLOSED";
  return doc.lines.some((l) => l.fulfilledQty.gt(0)) ? "PARTIAL" : "WAITING";
}

/** Perbedaan pesanan beli dan jual. */
export type OrderSide = {
  payDirection: PayDirection; // arah uang saat DP dibayar: OUT ke supplier, IN dari pelanggan
  cashKey: string;
  depositKey: string; // juga dipakai sebagai refType jurnal
  waiting: string; // "menunggu barang" | "menunggu pengiriman"
  moved: string; // "diterima" | "dikirim"
  fail: (message: string) => Error;
};

export type Deposit = { paid: Dec; returned: Dec; used: Dec; balance: Dec };

/** DP sebuah pesanan. Hanya pemakaian di faktur POSTED yang dihitung, jadi faktur yang batal melepas DP-nya. */
export async function readDeposit(db: Tx, side: OrderSide, orderId: number): Promise<Deposit> {
  const zero = new D(0);
  const allocations = await db.paymentAllocation.findMany({
    where: { documentId: orderId },
    select: { amount: true, payment: { select: { direction: true } } },
  });
  const usages = await db.depositUsage.findMany({
    where: { orderDocumentId: orderId, invoiceDocument: { status: "POSTED" } },
    select: { amount: true },
  });
  const sum = (forward: boolean) =>
    allocations
      .filter((a) => (a.payment.direction === side.payDirection) === forward)
      .reduce((s, a) => s.add(a.amount), zero);
  const paid = sum(true);
  const returned = sum(false);
  const used = usages.reduce((s, u) => s.add(u.amount), zero);
  return { paid, returned, used, balance: paid.sub(returned).sub(used) };
}

/**
 * Bayar DP (PAY) atau kembalikan (RETURN).
 * seenBalance = sisa DP yang dilihat pengguna: klik kedua membawa angka lama, jadi ditolak, bukan membayar dua kali.
 */
export async function moveOrderDeposit(
  tx: Tx,
  ctx: Ctx,
  side: OrderSide,
  doc: OrderDoc,
  p: { kind: "PAY" | "RETURN"; money: MoneyInput; seenBalance: string },
): Promise<{ paymentId: number; number: string; balance: Dec }> {
  const { branch, userId } = ctx;
  if (doc.status !== "POSTED") throw side.fail("DP hanya untuk pesanan yang sudah diposting.");
  const dp = await readDeposit(tx, side, doc.id);
  if (!dp.balance.eq(p.seenBalance))
    throw side.fail("DP pesanan ini baru saja berubah. Muat ulang halaman, lalu periksa lagi.");
  const amount = new D(p.money.amount);
  const pay = p.kind === "PAY";
  if (pay) {
    const state = orderState(doc);
    if (state === "DONE" || state === "CLOSED") throw side.fail("Pesanan ini sudah selesai atau ditutup.");
    const room = doc.total.sub(dp.paid.sub(dp.returned));
    if (amount.gt(room)) throw side.fail(`DP melebihi total pesanan. Paling banyak ${room.toFixed(2)}.`);
  } else if (amount.gt(dp.balance)) {
    throw side.fail(`Sisa DP hanya ${dp.balance.toFixed(2)}.`);
  }

  const depositAccount = (await mappedAccounts(tx, branch.id, [side.depositKey]))[side.depositKey];
  const money = await moneyAccount(
    tx,
    p.money,
    async () => (await mappedAccounts(tx, branch.id, [side.cashKey]))[side.cashKey],
  );
  if (money === depositAccount)
    throw side.fail("Akun kas atau bank sama dengan akun uang muka. Perbaiki Setting Perkiraan.");
  const direction: PayDirection = pay ? side.payDirection : side.payDirection === "IN" ? "OUT" : "IN";
  const n = await tx.paymentAllocation.count({ where: { documentId: doc.id, payment: { direction } } });
  const number = `${doc.number}-${pay ? "DP" : "DK"}${n + 1}`;
  const date = new Date();
  const payment = await tx.payment.create({
    data: {
      number,
      date,
      direction,
      method: p.money.method,
      amount,
      bankId: p.money.bankId,
      reference: p.money.reference,
      cashAccountId: p.money.cashAccountId ?? null,
      supplierId: doc.supplierId,
      customerId: doc.customerId,
      branchId: branch.id,
      userId,
      allocations: { create: { documentId: doc.id, amount } },
    },
    select: { id: true },
  });
  // uang masuk: Dr kas, Kr uang muka; uang keluar sebaliknya. Berlaku untuk pesanan beli maupun jual.
  const [debit, credit] = direction === "IN" ? [money, depositAccount] : [depositAccount, money];
  await postJournal(tx, {
    branch,
    date,
    refType: pay ? side.depositKey : `${side.depositKey}_RETURN`,
    refNo: number,
    note: `${pay ? "DP" : "Pengembalian DP"} pesanan ${doc.number}`,
    lines: [
      { accountId: debit, debit: amount },
      { accountId: credit, credit: amount },
    ],
  });
  return { paymentId: payment.id, number, balance: pay ? dp.balance.add(amount) : dp.balance.sub(amount) };
}

async function assertNoDeposit(tx: Tx, side: OrderSide, id: number, action: string) {
  const { balance } = await readDeposit(tx, side, id);
  if (balance.gt(0))
    throw side.fail(`Masih ada sisa DP ${balance.toFixed(2)}. Catat pengembaliannya sebelum ${action} pesanan.`);
}

/** Tutup pesanan yang sisanya tidak akan dipenuhi, atau buka lagi. */
export async function setOrderClosed(tx: Tx, side: OrderSide, doc: OrderDoc, closed: boolean): Promise<void> {
  const state = orderState(doc);
  if (!closed) {
    if (state !== "CLOSED") throw side.fail("Pesanan ini tidak sedang ditutup.");
  } else {
    if (state !== "PARTIAL" && state !== "WAITING")
      throw side.fail(`Hanya pesanan yang masih ${side.waiting} yang bisa ditutup.`);
    await assertNoDeposit(tx, side, doc.id, "menutup");
  }
  await tx.document.update({ where: { id: doc.id }, data: { closedAt: closed ? new Date() : null } });
}

/** Batalkan pesanan yang belum dipenuhi sama sekali. */
export async function voidOrderDoc(tx: Tx, ctx: Ctx, side: OrderSide, doc: OrderDoc, reason: string): Promise<void> {
  if (doc.status === "DRAFT") throw side.fail("Pesanan draf cukup dihapus.");
  if (doc.status === "VOID") throw side.fail("Pesanan ini sudah dibatalkan.");
  await assertVoidable(tx, ctx.branch, doc.date); // pesanan lama yang tidak jadi cukup ditutup
  if (doc.lines.some((l) => l.fulfilledQty.gt(0)))
    throw side.fail(`Sebagian barang sudah ${side.moved}. Batalkan fakturnya dulu, atau tutup pesanannya.`);
  await assertNoDeposit(tx, side, doc.id, "membatalkan");
  await tx.document.update({
    where: { id: doc.id },
    data: { status: "VOID", voidedAt: new Date(), voidedById: ctx.userId, voidReason: reason },
  });
}

export type FromOrder = { itemUnitId: number; qty: Dec | string; sourceLineId: number | null };

/** Baris faktur harus ada di pesanan, satuannya sama, dan tidak melebihi sisanya. Hasil: jumlah yang diambil tiap baris pesanan. */
export function matchOrder(order: OrderDoc, lines: FromOrder[], fail: (message: string) => Error): Map<number, Dec> {
  const state = orderState(order);
  if (state !== "WAITING" && state !== "PARTIAL")
    throw fail(`Pesanan ${order.number} sudah selesai, ditutup, atau belum diposting.`);
  const taken = new Map<number, Dec>();
  lines.forEach((l, i) => {
    const src = order.lines.find((o) => o.id === l.sourceLineId);
    if (!src) throw fail(`Baris ${i + 1}: barang tidak ada di pesanan ${order.number}.`);
    if (src.itemUnitId !== l.itemUnitId) throw fail(`Baris ${i + 1}: item atau satuan berbeda dengan pesanan.`);
    const sum = (taken.get(src.id) ?? new D(0)).add(l.qty);
    const left = src.qty.sub(src.fulfilledQty);
    if (sum.gt(left)) throw fail(`Baris ${i + 1}: jumlah melebihi sisa pesanan (${left.toString()}).`);
    taken.set(src.id, sum);
  });
  return taken;
}

/** Tanggal kirim yang diminta; boleh kosong, boleh sesudah hari ini, tidak boleh sebelum tanggal pesanan. */
export function deliveryDateOf(
  side: OrderSide,
  text: string | null | undefined,
  date: Date,
  timezone: string,
): Date | null {
  if (!text) return null;
  const day = startOfLocalDay(text, timezone);
  if (!day) throw side.fail("Tanggal kirim tidak valid.");
  if (text < localDate(date, timezone)) throw side.fail("Tanggal kirim tidak boleh sebelum tanggal pesanan.");
  return day;
}
