// Piutang pelanggan dan limit kredit. Aturan sementara (belum terverifikasi di iPOS): limit berlaku untuk semua cabang;
// yang dihitung adalah sisa piutang faktur terposting, pesanan tidak dihitung; limit 0 berarti tidak boleh kredit.
import { Prisma } from "../../generated/prisma/client";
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

/** Jumlah sisa piutang pelanggan di semua cabang. Dijumlahkan di database, jadi tidak melambat karena faktur lama. */
export async function customerReceivable(db: Tx, customerId: number): Promise<Dec> {
  const doc: Prisma.DocumentWhereInput = { customerId, status: "POSTED", type: { in: ["SALE", "OPENING_RECEIVABLE"] } };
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

/** Faktur melewati limit. Layar memakai kelas ini untuk menawarkan persetujuan kepada pemegang hak. */
export class CreditLimitError extends SalesError {}

/**
 * Pastikan piutang baru masih di dalam limit. Hasil true = melewati limit tetapi diizinkan.
 * Kunci per pelanggan dipegang sampai transaksi selesai: dua faktur bersamaan tidak bisa sama-sama memakai sisa limit yang sama.
 */
export async function checkCredit(
  tx: Tx,
  p: { customerId: number | null; debt: Dec; override: boolean },
): Promise<boolean> {
  if (!p.debt.gt(0)) return false;
  if (p.customerId === null)
    throw new SalesError("Penjualan kredit harus memakai pelanggan terdaftar. Pilih pelanggan atau lunasi fakturnya.");
  await advisoryLock(tx, `kredit:${p.customerId}`);
  const customer = await tx.customer.findUniqueOrThrow({
    where: { id: p.customerId },
    select: { name: true, creditLimit: true },
  });
  const current = await customerReceivable(tx, p.customerId);
  if (current.add(p.debt).lte(customer.creditLimit)) return false;
  if (p.override) return true;
  throw new CreditLimitError(
    customer.creditLimit.isZero()
      ? `Pelanggan ${customer.name} tidak punya limit kredit. Sisa tagihan ${p.debt.toFixed(2)} harus dilunasi atau diizinkan pemegang hak limit kredit.`
      : `Melebihi limit kredit ${customer.name}: limit ${customer.creditLimit.toFixed(2)}, piutang sekarang ${current.toFixed(2)}, faktur ini ${p.debt.toFixed(2)}.`,
  );
}
