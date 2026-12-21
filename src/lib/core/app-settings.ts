// Pengaturan Umum (Setting kunci "umum"), berlaku untuk semua cabang.
import { cache } from "react";
import { prisma } from "./prisma";

export const APP_NAME = "Kasirin"; // bawaan; bisa diganti di Pengaturan Umum
export const PAGE_SIZES = [10, 20, 50, 100];
export const DEFAULT_PAGE_SIZE = 20;

export type General = {
  appName: string;
  pageSize: number;
  /** jatuh tempo (hari) untuk supplier dan pelanggan yang terminnya 0 */
  dueDaysPurchase: number;
  dueDaysSale: number;
  /** total nota dibulatkan ke atas ke kelipatan ini; 0 = tanpa pembulatan */
  roundTo: number;
  stockCheck: StockCheck;
  /** beri tahu saat harga jual di bawah harga pokok */
  warnBelowCost: boolean;
  /** hutang dan piutang muncul di dashboard sekian hari sebelum jatuh tempo */
  remindDays: number;
  /**
   * Pajak bawaan formulir pembelian baru (pesanan, faktur tanpa pesanan, retur tanpa faktur), seperti
   * "Pajak Pada Menu Pembelian" di iPOS. Tetap bisa diubah per dokumen. Bawaannya tanpa pajak.
   */
  purchaseTaxMode: TaxMode;
  purchaseTaxRate: string; // persen, maksimal 2 desimal; "11" untuk 11/12 x 12% (barang bukan mewah)
};
export const TAX_MODES = [
  { value: "NONE", label: "Tanpa pajak" },
  { value: "EXCLUDE", label: "Ditambahkan ke total" },
  { value: "INCLUDE", label: "Sudah termasuk dalam harga" },
] as const;
export type TaxMode = (typeof TAX_MODES)[number]["value"];
/** Tarif pajak 0 sampai 100 dengan paling banyak 2 desimal, ditulis dengan titik. */
export const isTaxRate = (t: string) => /^\d{1,3}(\.\d{1,2})?$/.test(t) && Number(t) <= 100;
export const STOCK_CHECKS = [
  { value: "WARN", label: "Beri peringatan bila stok kurang" },
  { value: "MIN", label: "Beri peringatan bila stok menyentuh batas minimum" },
  { value: "BLOCK", label: "Tolak penjualan bila stok kurang" },
  { value: "NONE", label: "Tidak diperiksa" },
] as const;
export type StockCheck = (typeof STOCK_CHECKS)[number]["value"];
export const MAX_ROUND = 100_000;
const whole = (v: unknown, max: number) =>
  Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max ? (v as number) : 0;
const days = (v: unknown) => whole(v, 3650);

/** Bentuk yang sah dari isi Setting. Nilai yang rusak kembali ke bawaan, supaya halaman tidak ikut rusak. */
export function toGeneral(value: unknown): General {
  const v = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  return {
    appName: typeof v.appName === "string" && v.appName.trim() ? v.appName.trim().slice(0, 30) : APP_NAME,
    pageSize: PAGE_SIZES.includes(v.pageSize as number) ? (v.pageSize as number) : DEFAULT_PAGE_SIZE,
    dueDaysPurchase: days(v.dueDaysPurchase),
    dueDaysSale: days(v.dueDaysSale),
    roundTo: whole(v.roundTo, MAX_ROUND),
    stockCheck: STOCK_CHECKS.find((c) => c.value === v.stockCheck)?.value ?? "WARN",
    warnBelowCost: v.warnBelowCost === true,
    remindDays: whole(v.remindDays, 365),
    purchaseTaxMode: TAX_MODES.find((m) => m.value === v.purchaseTaxMode)?.value ?? "NONE",
    purchaseTaxRate: typeof v.purchaseTaxRate === "string" && isTaxRate(v.purchaseTaxRate) ? v.purchaseTaxRate : "11",
  };
}

/** Termin yang berlaku: milik supplier atau pelanggan, atau bawaan di Pengaturan Umum bila 0. */
export async function termOf(
  db: Pick<typeof prisma, "setting">,
  side: "dueDaysPurchase" | "dueDaysSale",
  creditDays: number,
): Promise<number> {
  if (creditDays > 0) return creditDays;
  return (await generalOf(db))[side];
}

/** Pengaturan Umum di dalam transaksi. Halaman memakai readGeneral. */
export async function generalOf(db: Pick<typeof prisma, "setting">): Promise<General> {
  return toGeneral((await db.setting.findUnique({ where: { key: "umum" } }))?.value);
}

/** Dibaca sekali saja untuk setiap halaman yang dibuka. */
export const readGeneral = cache(async () => {
  const row = await prisma.setting.findUnique({ where: { key: "umum" } });
  return toGeneral(row?.value);
});
