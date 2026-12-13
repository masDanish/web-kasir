// Bagian bersama modul Keuangan: kesalahan, konteks, dan pembaca isian.
import { Prisma } from "../../generated/prisma/client";
import type { BranchRef } from "./journal";

const D = Prisma.Decimal;
type Tx = Prisma.TransactionClient;

/** Kesalahan keuangan yang aman ditampilkan ke pengguna. */
export class FinanceError extends Error {}
export type FinanceCtx = { branch: BranchRef; userId: number };

export const isId = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v > 0 && v <= 2147483647;
export const record = (raw: unknown) => (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
export const readNote = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) || null : null);

/** Uang dari browser: hanya teks, maksimal 14 digit dan 2 desimal. */
export function readAmount(v: unknown, label: string): Prisma.Decimal {
  if (typeof v !== "string" || !/^\d{1,14}(\.\d{1,2})?$/.test(v))
    throw new FinanceError(`${label} tidak valid (angka, maksimal 2 desimal).`);
  return new D(v);
}

/** Akun yang boleh dipilih pengguna: ada, aktif, dan bukan akun induk. Urutan hasil mengikuti ids. */
export async function pickAccounts(tx: Tx, ids: number[]) {
  const rows = new Map((await tx.account.findMany({ where: { id: { in: ids } } })).map((a) => [a.id, a]));
  return ids.map((id) => {
    const a = rows.get(id);
    if (!a) throw new FinanceError("Akun tidak ditemukan. Muat ulang halaman.");
    if (a.isGroup) throw new FinanceError(`Akun ${a.code} ${a.name} adalah akun induk, pilih akun di bawahnya.`);
    if (!a.active) throw new FinanceError(`Akun ${a.code} ${a.name} nonaktif.`);
    return a;
  });
}

const CONTROL = {
  BELI_KREDIT: "hutang",
  RB_KREDIT: "hutang",
  JUAL_KREDIT: "piutang",
  RJ_KREDIT: "piutang",
  PO_DP: "uang muka pembelian",
  SO_DP: "uang muka penjualan",
  ITEM_PERS: "persediaan",
} as const;

/**
 * Akun yang saldonya harus sama dengan jumlah dokumennya (hutang, piutang, uang muka, persediaan).
 * Kas dan saldo awal perkiraan tidak boleh mengisinya langsung, supaya buku besar tidak berbeda dari daftar faktur dan stok.
 */
export async function controlAccounts(tx: Tx, branchId: number): Promise<Map<number, string>> {
  const maps = await tx.accountMapping.findMany({ where: { branchId, key: { in: Object.keys(CONTROL) } } });
  const items = await tx.item.findMany({
    where: { inventoryAccountId: { not: null } },
    select: { inventoryAccountId: true },
    distinct: ["inventoryAccountId"],
  });
  return new Map<number, string>([
    ...items.map((i) => [i.inventoryAccountId!, "persediaan"] as const),
    ...maps.map((m) => [m.accountId, CONTROL[m.key as keyof typeof CONTROL]] as const),
  ]);
}
