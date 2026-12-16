import { prisma } from "../core/prisma";

export const ITEM_TYPES = ["GOODS", "SERVICE", "ASSEMBLY", "NON_INVENTORY"] as const;
export type BasicType = (typeof ITEM_TYPES)[number];

export const TYPE_LABEL: Record<string, string> = {
  GOODS: "Barang",
  SERVICE: "Jasa",
  ASSEMBLY: "Rakitan",
  NON_INVENTORY: "Non Inventory",
};

// opsi barang/jasa pada berkas impor faktur Coretax
export const TAX_KINDS: Record<string, string> = { A: "Barang (A)", B: "Jasa (B)" };

// akun per item; kosong = memakai Setting Perkiraan cabang
export const ACCOUNT_FIELDS = [
  { field: "inventoryAccountId", label: "Akun persediaan", key: "ITEM_PERS", types: ["GOODS"] },
  { field: "cogsAccountId", label: "Akun HPP", key: "ITEM_HPP", types: ["GOODS", "ASSEMBLY"] },
  { field: "revenueAccountId", label: "Akun pendapatan", key: "ITEM_JUAL", types: ["GOODS", "ASSEMBLY"] },
  { field: "serviceAccountId", label: "Akun jasa", key: "ITEM_JASA", types: ["SERVICE"] },
  { field: "nonInventoryAccountId", label: "Akun non inventory", key: "ITEM_NONINVENTORY", types: ["NON_INVENTORY"] },
] as const;

export function checkItemCode(code: string): string | null {
  if (!code) return "Kode item wajib diisi.";
  if (!/^[A-Za-z0-9._/-]{1,30}$/.test(code)) {
    return "Kode item 1 sampai 30 karakter: huruf, angka, titik, garis bawah, garis miring, atau minus.";
  }
  return null;
}

export const idOrNull = (v: FormDataEntryValue | null) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

export function loadItem(id: number) {
  return prisma.item.findUnique({ where: { id }, include: { units: { include: { unit: true } } } });
}
export type LoadedItem = NonNullable<Awaited<ReturnType<typeof loadItem>>>;

// satuan dasar = satuan dengan konversi 1 (generik agar semua field baris satuan tetap terbaca)
export function baseUnitOf<T extends { conversion: { toString(): string } }>(units: T[]): T | null {
  return units.find((u) => Number(u.conversion.toString()) === 1) ?? null;
}
