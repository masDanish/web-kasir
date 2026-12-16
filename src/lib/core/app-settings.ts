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
};
const days = (v: unknown) => (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 3650 ? (v as number) : 0);

/** Bentuk yang sah dari isi Setting. Nilai yang rusak kembali ke bawaan, supaya halaman tidak ikut rusak. */
export function toGeneral(value: unknown): General {
  const v = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  return {
    appName: typeof v.appName === "string" && v.appName.trim() ? v.appName.trim().slice(0, 30) : APP_NAME,
    pageSize: PAGE_SIZES.includes(v.pageSize as number) ? (v.pageSize as number) : DEFAULT_PAGE_SIZE,
    dueDaysPurchase: days(v.dueDaysPurchase),
    dueDaysSale: days(v.dueDaysSale),
  };
}

/** Termin yang berlaku: milik supplier atau pelanggan, atau bawaan di Pengaturan Umum bila 0. */
export async function termOf(
  db: Pick<typeof prisma, "setting">,
  side: "dueDaysPurchase" | "dueDaysSale",
  creditDays: number,
): Promise<number> {
  if (creditDays > 0) return creditDays;
  return toGeneral((await db.setting.findUnique({ where: { key: "umum" } }))?.value)[side];
}

/** Dibaca sekali saja untuk setiap halaman yang dibuka. */
export const readGeneral = cache(async () => {
  const row = await prisma.setting.findUnique({ where: { key: "umum" } });
  return toGeneral(row?.value);
});
