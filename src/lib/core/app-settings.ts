// Pengaturan Umum (Setting kunci "umum"), berlaku untuk semua cabang.
import { cache } from "react";
import { prisma } from "./prisma";

export const APP_NAME = "Web Kasir"; // dipakai sampai pemilik mengisi nama sendiri
export const PAGE_SIZES = [10, 20, 50, 100];
export const DEFAULT_PAGE_SIZE = 20;

export type General = { appName: string; pageSize: number };

/** Bentuk yang sah dari isi Setting. Nilai yang rusak kembali ke bawaan, supaya halaman tidak ikut rusak. */
export function toGeneral(value: unknown): General {
  const v = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  return {
    appName: typeof v.appName === "string" && v.appName.trim() ? v.appName.trim().slice(0, 30) : APP_NAME,
    pageSize: PAGE_SIZES.includes(v.pageSize as number) ? (v.pageSize as number) : DEFAULT_PAGE_SIZE,
  };
}

/** Dibaca sekali saja untuk setiap halaman yang dibuka. */
export const readGeneral = cache(async () => {
  const row = await prisma.setting.findUnique({ where: { key: "umum" } });
  return toGeneral(row?.value);
});
