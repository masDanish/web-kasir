// Piutang pelanggan dan limit kredit. Aturan sementara (belum terverifikasi di iPOS): limit berlaku untuk semua cabang;
// yang dihitung adalah sisa piutang faktur terposting, pesanan tidak dihitung; limit 0 berarti tidak boleh kredit. Limit hari: 0 berarti tanpa limit, sesuai layar iPOS.
import { Prisma } from "../../generated/prisma/client";
import { localDate, startOfLocalDay } from "../core/dates";
import { advisoryLock } from "../core/lock";
import { payableFrom, payableSelect } from "../purchase/purchase-invoice";
import { SalesError } from "./sales-pricing";

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;
type Tx = Prisma.TransactionClient;

export const receivableSelect = payableSelect;
/** Sisa piutang satu faktur = total - pembayaran - potongan pelunasan - DP terpakai - retur. */
export const receivableFrom = (doc: Parameters<typeof payableFrom>[0]) => payableFrom(doc, "IN");
export const receivableOf = async (db: Tx, invoiceId: number) =>
  receivableFrom(await db.document.findUniqueOrThrow({ where: { id: invoiceId }, select: receivableSelect }));

/**
 * Jumlah sisa piutang pelanggan di semua cabang. Dijumlahkan di database, jadi tidak melambat karena faktur lama.
 * `before` diisi = hanya faktur yang bertanggal sebelum waktu itu.
 */
export async function customerReceivable(db: Tx, customerId: number, before?: Date): Promise<Dec> {
  const doc: Prisma.DocumentWhereInput = {
    customerId,
    status: "POSTED",
    type: { in: ["SALE", "OPENING_RECEIVABLE"] },
    ...(before && { date: { lt: before } }),
  };
  const zero = new D(0);
  const total = (await db.document.aggregate({ where: doc, _sum: { total: true } }))._sum.total ?? zero;
  const settled = async (direction: "IN" | "OUT") => {
    const { _sum } = await db.paymentAllocation.aggregate({
      where: { document: doc, payment: { direction } },
      _sum: { amount: true, discount: true },
    });
    return (_sum.amount ?? zero).add(_sum.discount ?? zero);
  };
  const paid = await settled("IN");
  const back = await settled("OUT");
  const deposit =
    (await db.depositUsage.aggregate({ where: { invoiceDocument: doc }, _sum: { amount: true } }))._sum.amount ?? zero;
  const returned =
    (
      await db.returnOffset.aggregate({
        where: { targetDocument: doc, returnDocument: { status: "POSTED" } },
        _sum: { amount: true },
      })
    )._sum.amount ?? zero;
  return total.sub(paid).add(back).sub(deposit).sub(returned);
}

/** Sisa piutang dari faktur yang umurnya lebih dari maxDays hari, dihitung dari tanggal fakturnya. 0 = tanpa limit hari. */
export async function oldReceivable(
  db: Tx,
  customerId: number,
  maxDays: number,
  timezone: string,
  now = new Date(),
): Promise<Dec> {
  if (maxDays === 0) return new D(0);
  const oldest = localDate(new Date(now.getTime() - maxDays * 86_400_000), timezone);
  return customerReceivable(db, customerId, startOfLocalDay(oldest, timezone)!);
}

/** Faktur melewati limit. Layar memakai kelas ini untuk menawarkan persetujuan kepada pemegang hak. */
export class CreditLimitError extends SalesError {}

/**
 * Pastikan piutang baru masih di dalam limit. Hasil true = melewati limit tetapi diizinkan.
 * Kunci per pelanggan dipegang sampai transaksi selesai: dua faktur bersamaan tidak bisa sama-sama memakai sisa limit yang sama.
 */
export async function checkCredit(
  tx: Tx,
  p: { customerId: number | null; debt: Dec; override: boolean; timezone: string },
): Promise<boolean> {
  if (!p.debt.gt(0)) return false;
  if (p.customerId === null)
    throw new SalesError("Penjualan kredit harus memakai pelanggan terdaftar. Pilih pelanggan atau lunasi fakturnya.");
  await advisoryLock(tx, `kredit:${p.customerId}`);
  const customer = await tx.customer.findUniqueOrThrow({
    where: { id: p.customerId },
    select: { name: true, creditLimit: true, maxDebtDays: true },
  });
  const current = await customerReceivable(tx, p.customerId);
  const old = await oldReceivable(tx, p.customerId, customer.maxDebtDays, p.timezone);
  const within = current.add(p.debt).lte(customer.creditLimit);
  if (within && !old.gt(0)) return false;
  if (p.override) return true;
  if (within)
    throw new CreditLimitError(
      `${customer.name} masih punya piutang ${old.toFixed(2)} yang umurnya lebih dari ${customer.maxDebtDays} hari. Lunasi dulu, atau minta izin pemegang hak limit kredit.`,
    );
  throw new CreditLimitError(
    customer.creditLimit.isZero()
      ? `Pelanggan ${customer.name} tidak punya limit kredit. Sisa tagihan ${p.debt.toFixed(2)} harus dilunasi atau diizinkan pemegang hak limit kredit.`
      : `Melebihi limit kredit ${customer.name}: limit ${customer.creditLimit.toFixed(2)}, piutang sekarang ${current.toFixed(2)}, faktur ini ${p.debt.toFixed(2)}.`,
  );
}
