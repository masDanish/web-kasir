import { prisma } from "../core/prisma";

export const MODE_LABEL: Record<string, string> = {
  SINGLE: "Satu harga",
  BY_QUANTITY: "Berdasarkan jumlah",
  BY_LEVEL: "Berdasarkan level pelanggan",
  BY_UNIT: "Berdasarkan satuan",
};
export const MODES = ["SINGLE", "BY_QUANTITY", "BY_LEVEL", "BY_UNIT"] as const;
export type Mode = (typeof MODES)[number];
export const MAX_LEVEL = 10; // sementara, sama dengan batas level di grup pelanggan

export function loadItemPrices(id: number) {
  return prisma.item.findUnique({
    where: { id },
    include: {
      units: {
        include: { unit: true, prices: { orderBy: [{ level: "asc" }, { minQty: "asc" }] } },
        orderBy: { id: "asc" },
      },
    },
  });
}
export type PricedItem = NonNullable<Awaited<ReturnType<typeof loadItemPrices>>>;

export type PriceLike = { level: number; minQty: { toString(): string } };

// apakah baris harga yang sudah ada cocok dengan mode tertentu
export function fitsMode(mode: Mode, r: PriceLike, isBaseUnit: boolean): boolean {
  const q1 = Number(r.minQty.toString()) === 1;
  if (mode === "SINGLE") return isBaseUnit && r.level === 1 && q1;
  if (mode === "BY_UNIT") return r.level === 1 && q1;
  if (mode === "BY_QUANTITY") return r.level === 1;
  return q1; // BY_LEVEL
}
