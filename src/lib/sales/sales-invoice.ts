// Faktur penjualan back office: barang keluar, piutang, potongan DP, pembayaran di muka, dan komisi dalam SATU transaksi database.
// Aturan sementara (belum terverifikasi di iPOS): satu faktur satu pesanan; jumlah tidak boleh melebihi sisa pesanan;
// stok boleh minus; biaya lain menjadi pendapatan (JUAL_BIAYA); melewati limit kredit butuh hak limitkredit.update.
import { Prisma } from "../../generated/prisma/client";
import { postCommission, voidCommission } from "./commission-journal";
import { commissionOf, TERMS_SELECT, termsOf } from "./commission";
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
import { matchOrder, type FromOrder } from "../purchase/orders";
import { documentDate, dueDateOf, readMoney, type MoneyInput } from "../purchase/purchase";
import { hasReturnOffset, livePayments } from "../purchase/purchase-invoice";
import { earnedPoints, expiryOf, pointBase, postPoints, readPointRule, voidPoints } from "../points/points";
import { checkCredit } from "./receivable";
import { issueGoods, paymentAccounts, saleJournalLines, stockNeeds } from "./sale-goods";
import {
  deleteSalesDraft,
  lockSales,
  SALES_INVOICE,
  SalesError,
  saveSalesDraft,
  settleSalesDraft,
  type SalesCtx,
  type SalesDoc,
  type SalesDraftInput,
} from "./sales";
import { lockSalesOrder, salesDepositOf } from "./sales-order";
import { lockStock } from "../stock/stock";
import { voidStock } from "../stock/stock-return";

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;
type Tx = Prisma.TransactionClient;
const REF = "SALE";

/** Faktur harus cocok dengan pesanannya: pelanggan, item, satuan, dan sisa jumlah. */
function checkOrder(order: SalesDoc, customerId: number | null, lines: FromOrder[]) {
  if (order.customerId !== customerId) throw new SalesError("Pelanggan faktur harus sama dengan pelanggan pesanan.");
  return matchOrder(order, lines, (m) => new SalesError(m));
}

/** dueDate null = otomatis dari termin kredit pelanggan. */
export function saveSalesInvoice(
  tx: Tx,
  ctx: SalesCtx,
  p: { id: number | null; clientKey: string; orderId: number | null; dueDate: string | null; input: SalesDraftInput },
) {
  const { input } = p;
  return saveSalesDraft(tx, ctx, SALES_INVOICE, {
    id: p.id,
    clientKey: p.clientKey,
    input: p.orderId === null ? { ...input, lines: input.lines.map((l) => ({ ...l, sourceLineId: null })) } : input,
    extra: async (date) => {
      const order = p.orderId === null ? null : await lockSalesOrder(tx, ctx, p.orderId);
      if (order) checkOrder(order, input.customerId, input.lines);
      const customer =
        input.customerId === null
          ? null
          : await tx.customer.findUnique({ where: { id: input.customerId }, select: { creditDays: true } });
      const term = customer ? await termOf(tx, "dueDaysSale", customer.creditDays) : 0;
      return { order, dueDate: dueDateOf(p.dueDate, date, term, ctx.branch.timezone) };
    },
  });
}

export const deleteSalesInvoice = (tx: Tx, ctx: SalesCtx, id: number) => deleteSalesDraft(tx, ctx, SALES_INVOICE, id);

export type PostedInvoice = { number: string; debt: Dec; overLimit: boolean; shortages: { code: string; qty: Dec }[] };

/**
 * Posting faktur. deposit = DP pesanan yang dipotong, payment = uang yang diterima sekarang; sisanya menjadi piutang.
 * overrideCredit = izin melewati limit; pemanggil WAJIB sudah memeriksa hak limitkredit.update.
 * Urutan kunci: faktur, pesanan, kredit pelanggan, stok, lalu nomor.
 */
export async function postSalesInvoice(
  tx: Tx,
  ctx: SalesCtx,
  p: { id: number; deposit: string; payment: MoneyInput | null; overrideCredit: boolean },
): Promise<PostedInvoice> {
  const { branch, userId } = ctx;
  const doc = await lockSales(tx, ctx, SALES_INVOICE, p.id);
  if (doc.status !== "DRAFT") throw new SalesError("Faktur ini sudah diposting atau dibatalkan.");
  const order = doc.sourceId === null ? null : await lockSalesOrder(tx, ctx, doc.sourceId);
  const taken = order ? checkOrder(order, doc.customerId, doc.lines) : new Map<number, Dec>();
  const priced = await settleSalesDraft(tx, ctx, SALES_INVOICE, doc, order);

  const deposit = new D(readMoney(p.deposit, "Potongan DP"));
  if (deposit.gt(0)) {
    if (!order) throw new SalesError("DP hanya bisa dipotong pada faktur dari pesanan.");
    const { balance } = await salesDepositOf(tx, order.id);
    if (deposit.gt(balance)) throw new SalesError(`Sisa DP pesanan hanya ${balance.toFixed(2)}.`);
    if (deposit.gt(priced.total)) throw new SalesError("Potongan DP melebihi total faktur.");
  }
  const paid = new D(p.payment?.amount ?? 0);
  const debt = priced.total.sub(deposit).sub(paid);
  if (debt.isNegative())
    throw new SalesError(`Pembayaran melebihi tagihan. Paling banyak ${priced.total.sub(deposit).toFixed(2)}.`);
  const overLimit = await checkCredit(tx, {
    customerId: doc.customerId,
    debt,
    override: p.overrideCredit,
    timezone: branch.timezone,
  });

  const warehouseId = doc.warehouseId!; // sudah dipastikan terisi oleh settleSalesDraft
  const leaves = await stockNeeds(tx, priced);
  await lockStock(
    tx,
    leaves.filter((l) => l.stocked).map((l) => ({ itemId: l.itemId, warehouseId })),
  );
  // waktu diambil setelah kunci stok, supaya transaksi yang baru selesai tidak dianggap terjadi sesudah faktur ini
  const date = documentDate(localDate(doc.date, branch.timezone), branch.timezone);
  await assertPeriodOpen(tx, branch, date);

  await tx.document.update({
    where: { id: doc.id },
    data: { status: "POSTED", date, creditApprovedById: overLimit ? userId : null },
  });
  for (const [id, qty] of taken)
    await tx.documentLine.update({ where: { id }, data: { fulfilledQty: { increment: qty } } });
  const goods = await issueGoods(
    tx,
    { branch, refType: REF, refNo: doc.number, date, warehouseId },
    priced,
    leaves,
    doc.lines.map((l) => l.id),
  );

  const people = await tx.salesperson.findMany({
    where: { id: { in: doc.sales.map((s) => s.salespersonId) } },
    select: { id: true, ...TERMS_SELECT },
  });
  const commissions: Dec[] = [];
  for (const s of doc.sales) {
    const terms = termsOf(people.find((x) => x.id === s.salespersonId)!);
    const commission = commissionOf(terms, priced, s.commission);
    commissions.push(commission);
    await tx.documentSales.update({
      where: { documentId_position: { documentId: doc.id, position: s.position } },
      data: { ...terms, commission },
    });
  }

  if (order && deposit.gt(0))
    await tx.depositUsage.create({ data: { orderDocumentId: order.id, invoiceDocumentId: doc.id, amount: deposit } });
  const rule = await readPointRule(tx);
  if (doc.customerId !== null)
    await postPoints(tx, { branch, userId, date, refNo: doc.number }, { documentId: doc.id }, doc.customerId, [
      {
        type: "EARN",
        points: earnedPoints(rule, {
          base: pointBase(
            priced.lines,
            priced.lines.map((l) => l.goods),
          ),
          total: priced.total,
          day: localDate(date, branch.timezone),
        }),
        expiresAt: expiryOf(rule, date, branch.timezone),
      },
    ]);
  const journal: JournalLineInput[] = [];
  if (p.payment) {
    const [accountId] = await paymentAccounts(tx, branch.id, "JUAL", [p.payment]);
    await tx.payment.create({
      data: {
        number: `${doc.number}-1`,
        date,
        direction: "IN",
        method: p.payment.method,
        amount: paid,
        bankId: p.payment.bankId,
        reference: p.payment.reference,
        customerId: doc.customerId,
        branchId: branch.id,
        userId,
        allocations: { create: { documentId: doc.id, amount: paid } },
      },
    });
    journal.push({ accountId, debit: paid });
  }
  const account = async (key: "SO_DP" | "JUAL_KREDIT" | "JUAL_BIAYA") =>
    (await mappedAccounts(tx, branch.id, [key]))[key];
  if (deposit.gt(0)) journal.push({ accountId: await account("SO_DP"), debit: deposit });
  if (debt.gt(0)) journal.push({ accountId: await account("JUAL_KREDIT"), debit: debt });
  if (priced.otherCost.gt(0)) journal.push({ accountId: await account("JUAL_BIAYA"), credit: priced.otherCost });
  journal.push(...(await saleJournalLines(tx, branch.id, "JUAL", priced, goods)));
  await postJournal(tx, {
    branch,
    date,
    refType: REF,
    refNo: doc.number,
    note: `Penjualan ${doc.number}`,
    lines: journal,
  });
  await postCommission(tx, { branch, date, refType: REF, refNo: doc.number }, "JUAL", commissions);
  return { number: doc.number, debt, overLimit, shortages: goods.shortages };
}

/** Batalkan faktur: barang kembali dengan biaya asal, jurnal dibalik, uang dikembalikan, dan DP serta jumlah pesanan dilepas lagi. */
export async function voidSalesInvoice(tx: Tx, ctx: SalesCtx, id: number, reason: string): Promise<void> {
  const { branch, userId } = ctx;
  const doc = await lockSales(tx, ctx, SALES_INVOICE, id);
  if (doc.status === "DRAFT") throw new SalesError("Faktur draf cukup dihapus.");
  if (doc.status === "VOID") throw new SalesError("Faktur ini sudah dibatalkan.");
  await assertVoidable(tx, branch, doc.date);
  if (doc.sourceId !== null) await lockSalesOrder(tx, ctx, doc.sourceId);
  if (await tx.document.count({ where: { sourceId: id, type: "SALES_RETURN", status: "POSTED" } })) {
    throw new SalesError("Faktur ini sudah punya retur. Batalkan returnya lebih dulu.");
  }
  if (await hasReturnOffset(tx, id))
    throw new SalesError("Piutang faktur ini sudah dipotong retur lain. Batalkan returnya lebih dulu.");
  const payments = await livePayments(tx, id);
  // pembayaran saat posting ikut jurnal faktur; pelunasan sesudahnya punya jurnal sendiri dan harus dibatalkan lebih dulu
  if (payments.some((x) => x.number !== `${doc.number}-1`))
    throw new SalesError("Faktur ini sudah punya pelunasan piutang. Batalkan pelunasannya lebih dulu.");

  const ref = { branch, refType: REF, refNo: doc.number };
  // faktur yang hanya berisi jasa tidak pernah menyentuh stok
  if (await tx.stockPosting.findUnique({ where: { refType_refNo: { refType: REF, refNo: doc.number } } }))
    await voidStock(tx, { ...ref, date: new Date() });
  const date = new Date();
  await tx.document.update({
    where: { id },
    data: { status: "VOID", voidedAt: date, voidedById: userId, voidReason: reason },
  });
  for (const l of doc.lines) {
    if (l.sourceLineId !== null)
      await tx.documentLine.update({ where: { id: l.sourceLineId }, data: { fulfilledQty: { decrement: l.qty } } });
  }
  for (const x of payments) {
    await tx.payment.create({
      data: {
        number: `${doc.number}-V1`,
        date,
        direction: "OUT",
        method: x.method,
        amount: x.amount,
        bankId: x.bankId,
        reference: x.reference,
        customerId: x.customerId,
        branchId: branch.id,
        userId,
        allocations: { create: { documentId: id, amount: x.amount } },
      },
    });
  }
  await voidPoints(tx, { branch, userId, date, refNo: doc.number }, { documentId: id });
  // faktur gratis tanpa HPP tidak punya jurnal
  if (
    await tx.journal.findUnique({ where: { refType_refNo: { refType: REF, refNo: doc.number } }, select: { id: true } })
  ) {
    await reverseJournal(tx, { ...ref, date, note: `Batal ${doc.number}: ${reason}` });
  }
  await voidCommission(tx, { ...ref, date, note: `Batal ${doc.number}: ${reason}` });
}
