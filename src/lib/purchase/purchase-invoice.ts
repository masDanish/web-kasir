// Faktur pembelian: barang masuk, hutang, potongan DP, dan pembayaran di muka dalam SATU transaksi database.
// Aturan sementara (belum terverifikasi di iPOS): satu faktur satu pesanan; jumlah tidak boleh melebihi sisa pesanan;
// jasa dan non-inventori dibebankan ke akun HPP item; harga pokok master mengikuti pembelian terakhir.
import { Prisma, type PayDirection } from "../../generated/prisma/client";
import {
  assertPeriodOpen,
  assertVoidable,
  mappedAccounts,
  postJournal,
  reverseJournal,
  type JournalLineInput,
} from "../accounting/journal";
import { termOf } from "../core/app-settings";
import { localDate } from "../core/dates";
import { matchOrder, type FromOrder, type OrderDoc } from "./orders";
import {
  deleteDraft,
  documentDate,
  dueDateOf,
  INVOICE,
  lockDraft,
  moneyAccount,
  PurchaseError,
  readMoney,
  repriceDraft,
  saveDraft,
  checkDocAccounts,
  storedAccounts,
  type DraftInput,
  type MoneyInput,
  type PurchaseCtx,
} from "./purchase";
import { depositOf, lockOrder } from "./purchase-order";
import { lockStock, postStockIn } from "../stock/stock";
import { itemAccounts } from "../stock/stock-journal";
import { voidStock } from "../stock/stock-return";

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;
type Tx = Prisma.TransactionClient;
const REF = "PURCHASE";

export type Payable = { total: Dec; paid: Dec; discount: Dec; deposit: Dec; returned: Dec; balance: Dec };

export const payableSelect = {
  status: true,
  total: true,
  allocations: { select: { amount: true, discount: true, payment: { select: { direction: true } } } },
  depositsReceived: { select: { amount: true } },
  offsetsReceived: { where: { returnDocument: { status: "POSTED" } }, select: { amount: true } },
} as const satisfies Prisma.DocumentSelect;

/**
 * Sisa hutang faktur = total - pembayaran - potongan pelunasan - DP terpakai - retur. Faktur yang bukan POSTED tidak punya hutang.
 * Piutang faktur penjualan memakai rumus yang sama dengan arah uang IN.
 */
export function payableFrom(
  doc: Prisma.DocumentGetPayload<{ select: typeof payableSelect }>,
  direction: PayDirection = "OUT",
): Payable {
  const zero = new D(0);
  // pembatalan pelunasan adalah pembayaran berlawanan arah, jadi uang dan potongannya saling menghapus
  const net = (key: "amount" | "discount") =>
    doc.allocations.reduce((s, a) => (a.payment.direction === direction ? s.add(a[key]) : s.sub(a[key])), zero);
  const [paid, discount] = [net("amount"), net("discount")];
  const deposit = doc.depositsReceived.reduce((s, x) => s.add(x.amount), zero);
  const returned = doc.offsetsReceived.reduce((s, x) => s.add(x.amount), zero);
  const balance = doc.status === "POSTED" ? doc.total.sub(paid).sub(discount).sub(deposit).sub(returned) : zero;
  return { total: doc.total, paid, discount, deposit, returned, balance };
}

/** Pembayaran sebuah faktur yang masih berlaku: tanpa pelunasan yang sudah dibatalkan beserta pembaliknya. */
export async function livePayments(tx: Tx, documentId: number) {
  return (
    await tx.paymentAllocation.findMany({
      where: { documentId, payment: { reversesId: null, reversedBy: null } },
      include: { payment: true },
      orderBy: { paymentId: "asc" }, // tanpa urutan, nomor pembaliknya bisa tertukar
    })
  ).map((a) => a.payment);
}

export const payableOf = async (db: Tx, invoiceId: number) =>
  payableFrom(await db.document.findUniqueOrThrow({ where: { id: invoiceId }, select: payableSelect }));

/** Faktur harus cocok dengan pesanannya: supplier, item, satuan, dan sisa jumlah. */
function checkOrder(order: OrderDoc, supplierId: number | null, lines: FromOrder[]) {
  if (order.supplierId !== supplierId) throw new PurchaseError("Supplier faktur harus sama dengan supplier pesanan.");
  return matchOrder(order, lines, (m) => new PurchaseError(m));
}

/** dueDate null = otomatis dari lama kredit supplier. */
export function saveInvoice(
  tx: Tx,
  ctx: PurchaseCtx,
  p: { id: number | null; clientKey: string; orderId: number | null; dueDate: string | null; input: DraftInput },
) {
  const { timezone } = ctx.branch;
  const input =
    p.orderId === null ? { ...p.input, lines: p.input.lines.map((l) => ({ ...l, sourceLineId: null })) } : p.input;
  return saveDraft(tx, ctx, INVOICE, {
    id: p.id,
    clientKey: p.clientKey,
    input,
    extra: async (date) => {
      if (p.orderId !== null) checkOrder(await lockOrder(tx, ctx, p.orderId), input.supplierId, input.lines);
      const { creditDays } = await tx.supplier.findUniqueOrThrow({
        where: { id: input.supplierId },
        select: { creditDays: true },
      });
      return {
        sourceId: p.orderId,
        dueDate: dueDateOf(p.dueDate, date, await termOf(tx, "dueDaysPurchase", creditDays), timezone),
      };
    },
  });
}

export const deleteInvoice = (tx: Tx, ctx: PurchaseCtx, id: number) => deleteDraft(tx, ctx, INVOICE, id);

/** Harga pokok master = biaya per satuan dasar pada pembelian terakhir yang masih berlaku. Barang gratis tidak dihitung. */
async function refreshCostPrice(tx: Tx, itemIds: number[]) {
  // urut supaya dua faktur dengan item yang sama tidak saling menunggu
  for (const itemId of [...new Set(itemIds)].sort((a, b) => a - b)) {
    const last = await tx.documentLine.findFirst({
      where: { itemId, cost: { gt: 0 }, document: { type: "PURCHASE", status: "POSTED" } },
      orderBy: [{ document: { date: "desc" } }, { id: "desc" }],
      select: { cost: true, qty: true, conversion: true },
    });
    if (!last) continue;
    await tx.item.update({
      where: { id: itemId },
      data: { costPrice: last.cost.div(last.qty.mul(last.conversion)).toDecimalPlaces(2, D.ROUND_HALF_UP) },
    });
  }
}

/**
 * Posting faktur. deposit = DP pesanan yang dipotong, payment = uang yang dibayar sekarang; sisanya menjadi hutang.
 * Urutan kunci: faktur, pesanan, stok, lalu nomor.
 */
export async function postInvoice(
  tx: Tx,
  ctx: PurchaseCtx,
  p: { id: number; deposit: string; payment: MoneyInput | null },
): Promise<{ number: string; debt: Dec }> {
  const { branch, userId } = ctx;
  const doc = await lockDraft(tx, ctx, INVOICE, p.id);
  if (doc.status !== "DRAFT") throw new PurchaseError("Faktur ini sudah diposting atau dibatalkan.");
  const order = doc.sourceId === null ? null : await lockOrder(tx, ctx, doc.sourceId);
  const priced = await repriceDraft(tx, ctx, doc);
  const chosen = storedAccounts(doc);
  await checkDocAccounts(tx, branch.id, chosen);
  const taken = order ? checkOrder(order, doc.supplierId, doc.lines) : new Map<number, Dec>();

  const deposit = new D(readMoney(p.deposit, "Potongan DP"));
  if (deposit.gt(0)) {
    if (!order) throw new PurchaseError("DP hanya bisa dipotong pada faktur dari pesanan.");
    const { balance } = await depositOf(tx, order.id);
    if (deposit.gt(balance)) throw new PurchaseError(`Sisa DP pesanan hanya ${balance.toFixed(2)}.`);
    if (deposit.gt(priced.total)) throw new PurchaseError("Potongan DP melebihi total faktur.");
  }
  const paid = new D(p.payment?.amount ?? 0);
  const debt = priced.total.sub(deposit).sub(paid);
  if (debt.isNegative())
    throw new PurchaseError(`Pembayaran melebihi tagihan. Paling banyak ${priced.total.sub(deposit).toFixed(2)}.`);

  const warehouseId = doc.warehouseId!; // sudah dipastikan terisi oleh repriceDraft
  const stocked = doc.lines
    .map((l, i) => ({ line: l, item: priced.items[i], calc: priced.lines[i] }))
    .filter((x) => x.item.type === "GOODS");
  await lockStock(
    tx,
    stocked.map((x) => ({ itemId: x.item.itemId, warehouseId })),
  );
  // waktu diambil setelah kunci stok, supaya penjualan yang baru selesai tidak dianggap terjadi sesudah faktur ini
  const date = documentDate(localDate(doc.date, branch.timezone), branch.timezone);
  await assertPeriodOpen(tx, branch, date);

  for (const [i, l] of doc.lines.entries())
    await tx.documentLine.update({ where: { id: l.id }, data: { cost: priced.lines[i].cost } });
  await tx.document.update({ where: { id: doc.id }, data: { status: "POSTED", date } });
  for (const [id, qty] of taken)
    await tx.documentLine.update({ where: { id }, data: { fulfilledQty: { increment: qty } } });
  await refreshCostPrice(
    tx,
    stocked.map((x) => x.item.itemId),
  );

  const stock =
    stocked.length === 0
      ? []
      : (
          await postStockIn(tx, {
            branch,
            refType: REF,
            refNo: doc.number,
            date,
            lines: stocked.map((x) => ({
              itemId: x.item.itemId,
              warehouseId,
              qty: x.calc.baseQty,
              unitCost: x.calc.unitCost,
              docLineId: x.line.id,
              serials: x.line.serialNos,
            })),
          })
        ).done;

  if (order && deposit.gt(0))
    await tx.depositUsage.create({ data: { orderDocumentId: order.id, invoiceDocumentId: doc.id, amount: deposit } });
  if (p.payment) {
    await tx.payment.create({
      data: {
        number: `${doc.number}-1`,
        date,
        direction: "OUT",
        method: p.payment.method,
        amount: paid,
        bankId: p.payment.bankId,
        reference: p.payment.reference,
        cashAccountId: p.payment.cashAccountId ?? null,
        supplierId: doc.supplierId,
        branchId: branch.id,
        userId,
        allocations: { create: { documentId: doc.id, amount: paid } },
      },
    });
  }

  const acc = await itemAccounts(
    tx,
    branch.id,
    priced.items.map((x) => x.itemId),
  );
  const account = async (key: "BELI_PAJAK" | "PO_DP" | "BELI_KREDIT" | "BELI_TUNAI") =>
    (await mappedAccounts(tx, branch.id, [key]))[key];
  const lines: JournalLineInput[] = [];
  stocked.forEach((x, i) => {
    const a = acc.get(x.item.itemId)!;
    const diff = x.calc.cost.sub(stock[i].value); // selisih sen karena HPP per satuan tidak habis dibagi
    lines.push({ accountId: a.inventory, debit: stock[i].value });
    lines.push(diff.isNegative() ? { accountId: a.cogs, credit: diff.neg() } : { accountId: a.cogs, debit: diff });
  });
  priced.items.forEach((x, i) => {
    if (x.type !== "GOODS") lines.push({ accountId: acc.get(x.itemId)!.cogs, debit: priced.lines[i].cost });
  });
  if (priced.tax.gt(0))
    lines.push({ accountId: chosen.taxAccountId ?? (await account("BELI_PAJAK")), debit: priced.tax });
  // biaya lain ke akun sendiri tidak ada di HPP barang; yang dibayar terpisah tidak ada di total
  if (priced.otherCostExpensed) lines.push({ accountId: chosen.otherCostAccountId!, debit: priced.otherCost });
  if (priced.otherCostSeparate) lines.push({ accountId: chosen.otherCostFromId!, credit: priced.otherCost });
  if (deposit.gt(0)) lines.push({ accountId: await account("PO_DP"), credit: deposit });
  if (p.payment)
    lines.push({ accountId: await moneyAccount(tx, p.payment, () => account("BELI_TUNAI")), credit: paid });
  if (debt.gt(0)) lines.push({ accountId: await account("BELI_KREDIT"), credit: debt });
  await postJournal(tx, { branch, date, refType: REF, refNo: doc.number, note: `Pembelian ${doc.number}`, lines });
  return { number: doc.number, debt };
}

/** Ada retur berlaku yang memotong tagihan faktur ini. */
export const hasReturnOffset = async (db: Tx, id: number) =>
  (await db.returnOffset.count({ where: { targetDocumentId: id, returnDocument: { status: "POSTED" } } })) > 0;

/** Batalkan faktur: stok ditarik, jurnal dibalik, uang kembali, dan DP serta jumlah pesanan dilepas lagi. */
export async function voidInvoice(tx: Tx, ctx: PurchaseCtx, id: number, reason: string): Promise<void> {
  const { branch, userId } = ctx;
  const doc = await lockDraft(tx, ctx, INVOICE, id);
  if (doc.status === "DRAFT") throw new PurchaseError("Faktur draf cukup dihapus.");
  if (doc.status === "VOID") throw new PurchaseError("Faktur ini sudah dibatalkan.");
  await assertVoidable(tx, branch, doc.date);
  if (doc.sourceId !== null) await lockOrder(tx, ctx, doc.sourceId);
  if (await tx.document.count({ where: { sourceId: id, type: "PURCHASE_RETURN", status: "POSTED" } })) {
    throw new PurchaseError("Faktur ini sudah punya retur. Batalkan returnya lebih dulu.");
  }
  if (await hasReturnOffset(tx, id))
    throw new PurchaseError("Hutang faktur ini sudah dipotong retur lain. Batalkan returnya lebih dulu.");
  const payments = await livePayments(tx, id);
  // pembayaran saat posting ikut jurnal faktur; pelunasan sesudahnya punya jurnal sendiri dan harus dibatalkan lebih dulu
  if (payments.some((x) => x.number !== `${doc.number}-1`))
    throw new PurchaseError("Faktur ini sudah punya pelunasan hutang. Batalkan pelunasannya lebih dulu.");

  const goods = await tx.stockMovement.findMany({
    where: { refType: REF, refNo: doc.number },
    select: { itemId: true, warehouseId: true },
  });
  await lockStock(tx, goods);
  const date = new Date();
  if (goods.length > 0) await voidStock(tx, { branch, refType: REF, refNo: doc.number, date });
  await tx.document.update({
    where: { id },
    data: { status: "VOID", voidedAt: date, voidedById: userId, voidReason: reason },
  });
  for (const l of doc.lines) {
    if (l.sourceLineId !== null)
      await tx.documentLine.update({ where: { id: l.sourceLineId }, data: { fulfilledQty: { decrement: l.qty } } });
  }
  await refreshCostPrice(
    tx,
    goods.map((g) => g.itemId),
  );
  for (const x of payments) {
    await tx.payment.create({
      data: {
        number: `${doc.number}-V1`,
        date,
        direction: "IN",
        method: x.method,
        amount: x.amount,
        bankId: x.bankId,
        reference: x.reference,
        cashAccountId: x.cashAccountId,
        supplierId: x.supplierId,
        branchId: branch.id,
        userId,
        allocations: { create: { documentId: id, amount: x.amount } },
      },
    });
  }
  await reverseJournal(tx, { branch, date, refType: REF, refNo: doc.number, note: `Batal ${doc.number}: ${reason}` });
}
