// Keadaan toko dan alat bersama untuk prisma/data-transaksi.ts.
import { randomUUID } from "node:crypto";
import { Prisma } from "../../src/generated/prisma/client";
import { FinanceError } from "../../src/lib/accounting/finance";
import { JournalError } from "../../src/lib/accounting/journal";
import { localDate } from "../../src/lib/core/dates";
import { prisma } from "../../src/lib/core/prisma";
import { PosError } from "../../src/lib/pos/pos-pricing";
import { parseMoneyInput, PurchaseError } from "../../src/lib/purchase/purchase";
import { StockError } from "../../src/lib/stock/stock";
import { antara, Asli, peluang } from "./jam";
import type { isiMaster } from "./master";

export const D = Prisma.Decimal;
export type Dec = Prisma.Decimal;
export type Tx = Prisma.TransactionClient;
export const HARI = 86_400_000;
export const tx = <T>(fn: (t: Tx) => Promise<T>) => prisma.$transaction(fn, { timeout: 60_000, maxWait: 20_000 });
export const kunci = () => randomUUID();
export const nilai = (x: Dec | number | string) => new D(x).toFixed(2);

export type Cabang = {
  branch: { id: number; code: string; timezone: string };
  nama: string;
  gudang: number;
  kasir: number;
  ramai: number; // rata-rata nota sehari
  nomor: number;
};
type Master = Awaited<ReturnType<typeof isiMaster>>;
/** Diisi sekali oleh data-transaksi.ts sebelum kejadian pertama. */
export const T = {} as Master & {
  akun: Record<string, number>;
  cabang: Cabang[];
  pusat: Cabang;
  orang: { admin: number; gudang: number; akun: number };
  /** waktu saldo awal data-contoh.ts; barangnya baru dijual sesudah itu */
  saldoLama: number | null;
};

export const jumlah = new Map<string, number>();
export const ditolak = new Map<string, number>();
const ATURAN = [PosError, PurchaseError, StockError, FinanceError, JournalError];
/** Satu kejadian. Penolakan aturan usaha (stok, limit) dicatat lalu dilewati; galat lain menghentikan skrip. */
export async function coba<R>(nama: string, fn: () => Promise<R>): Promise<R | null> {
  try {
    const r = await fn();
    jumlah.set(nama, (jumlah.get(nama) ?? 0) + 1);
    return r;
  } catch (e) {
    if (!ATURAN.some((k) => e instanceof k)) throw e;
    const pesan = `${nama}: ${(e as Error).message.slice(0, 160)}`;
    ditolak.set(pesan, (ditolak.get(pesan) ?? 0) + 1);
    return null;
  }
}

/** Stok satu gudang: id item ke jumlah satuan dasar. */
export const stok = async (gudang: number) =>
  new Map(
    (await prisma.stockBalance.findMany({ where: { warehouseId: gudang } })).map((s) => [s.itemId, Number(s.qty)]),
  );
export async function saldo(c: Cabang, kode: string) {
  const r = await prisma.journalLine.aggregate({
    _sum: { debit: true, credit: true },
    where: { accountId: T.akun[kode], journal: { branchId: c.branch.id } },
  });
  return Number(r._sum.debit ?? 0) - Number(r._sum.credit ?? 0);
}

export const tambahHari = (s: string, n: number) =>
  localDate(new Asli(new Asli(`${s}T00:00:00Z`).getTime() + n * HARI), "UTC");
export const hariIni = (c: Cabang) => localDate(new Date(), c.branch.timezone);

export const tunai = (n: Dec | string | number) => parseMoneyInput({ method: "CASH", amount: nilai(n) });
export const transfer = (n: Dec | string | number) =>
  parseMoneyInput({
    method: "TRANSFER",
    bankId: peluang(0.7) ? T.bank1.id : T.bank2.id,
    amount: nilai(n),
    reference: `TRF${antara(100000, 999999)}`,
  });

let urutSeri = 0;
export const seriBaru = (kode: string, n: number) =>
  Array.from({ length: n }, () => `${kode.slice(3)}-${String(++urutSeri).padStart(5, "0")}`);
export const BERSERI = ["CTH013", "CTH131", "CTH132"];

/** Baris pesanan (beli atau jual) yang belum dipenuhi seluruhnya. */
export async function sisaPesanan(orderId: number) {
  const baris = await prisma.documentLine.findMany({
    where: { documentId: orderId },
    include: { item: true },
    orderBy: { lineNo: "asc" },
  });
  return baris.map((l) => ({ l, sisa: l.qty.sub(l.fulfilledQty) })).filter((x) => x.sisa.gt(0));
}
/** Faktur terbaru yang belum dibayar dan belum diretur. */
export const fakturTerakhir = (c: Cabang, type: "SALE" | "PURCHASE") =>
  prisma.document.findFirst({
    where: { type, status: "POSTED", branchId: c.branch.id, allocations: { none: {} }, derived: { none: {} } },
    orderBy: { id: "desc" },
    include: { lines: { include: { item: true }, orderBy: { lineNo: "asc" } } },
  });
