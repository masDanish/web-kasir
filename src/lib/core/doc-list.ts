import type { Prisma } from "@/generated/prisma/client";
import { localDate, startOfLocalDay } from "./dates";
import { first } from "./paging";

type Raw = string | string[] | undefined;
export type DocListSP = { q?: Raw; page?: Raw; hari?: Raw; gudang?: Raw; urut?: Raw };

/** Pilihan "tampilkan data selama ... hari terakhir" di daftar dokumen; kosong = semua. */
export const DAY_OPTIONS = [7, 30, 90, 365];
export const SORTS = {
  baru: "Terbaru dicatat",
  tanggal: "Tanggal terbaru",
  "tanggal-lama": "Tanggal terlama",
  nomor: "Nomor A ke Z",
  pihak: "Supplier A ke Z",
  besar: "Nilai terbesar",
} as const;
export type Sort = keyof typeof SORTS;

/**
 * Saringan bersama daftar dokumen: hari terakhir (menurut zona waktu cabang), gudang, dan urutan. Nilai asing diabaikan.
 * `defaultDays` dipakai bila hari tidak dikirim (daftar persediaan iPOS bawaannya 7 hari); "semua" = semua tanggal.
 */
export function readDocList(sp: DocListSP, timezone: string, now = new Date(), defaultDays: number | null = null) {
  const rawDays = first(sp.hari);
  const days = sp.hari === undefined ? defaultDays : (DAY_OPTIONS.find((d) => String(d) === rawDays) ?? null);
  const rawWarehouse = first(sp.gudang);
  const warehouseId = /^[1-9]\d{0,8}$/.test(rawWarehouse) ? Number(rawWarehouse) : null;
  const rawSort = first(sp.urut);
  const sort: Sort = Object.hasOwn(SORTS, rawSort) ? (rawSort as Sort) : "baru";
  const since = days
    ? startOfLocalDay(localDate(new Date(now.getTime() - (days - 1) * 86_400_000), timezone), timezone)
    : null;
  return {
    days,
    warehouseId,
    sort,
    since,
    active: days !== defaultDays || warehouseId !== null || sort !== "baru",
    params: {
      ...(days ? { hari: String(days) } : defaultDays !== null && { hari: "semua" }),
      ...(warehouseId && { gudang: String(warehouseId) }),
      ...(sort !== "baru" && { urut: sort }),
    } as Record<string, string>,
  };
}

/** Urutan dokumen; id selalu ikut supaya halaman berikutnya tidak mengulang baris. */
export function docOrder(
  sort: Sort,
  party: "supplier" | "customer" = "supplier",
): Prisma.DocumentOrderByWithRelationInput[] {
  switch (sort) {
    case "tanggal":
      return [{ date: "desc" }, { id: "desc" }];
    case "tanggal-lama":
      return [{ date: "asc" }, { id: "asc" }];
    case "nomor":
      return [{ number: "asc" }, { id: "asc" }];
    case "pihak":
      return [{ [party]: { name: "asc" } }, { id: "desc" }];
    case "besar":
      return [{ total: "desc" }, { id: "desc" }];
    default:
      return [{ id: "desc" }];
  }
}

export function paymentOrder(sort: Sort, party: "supplier" | "customer"): Prisma.PaymentOrderByWithRelationInput[] {
  switch (sort) {
    case "tanggal":
      return [{ date: "desc" }, { id: "desc" }];
    case "tanggal-lama":
      return [{ date: "asc" }, { id: "asc" }];
    case "nomor":
      return [{ number: "asc" }, { id: "asc" }];
    case "pihak":
      return [{ [party]: { name: "asc" } }, { id: "desc" }];
    case "besar":
      return [{ amount: "desc" }, { id: "desc" }];
    default:
      return [{ id: "desc" }];
  }
}

/** Urutan yang berlaku untuk dokumen persediaan (tanpa pihak dan nilai). */
export const STOCK_SORTS: Sort[] = ["baru", "tanggal", "tanggal-lama", "nomor"];

export function stockDocOrder(sort: Sort): Prisma.StockDocumentOrderByWithRelationInput[] {
  switch (sort) {
    case "tanggal":
      return [{ date: "desc" }, { id: "desc" }];
    case "tanggal-lama":
      return [{ date: "asc" }, { id: "asc" }];
    case "nomor":
      return [{ number: "asc" }, { id: "asc" }];
    default:
      return [{ id: "desc" }];
  }
}
