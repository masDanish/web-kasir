import type { Prisma } from "../generated/prisma/client";
import { prisma } from "./prisma";

export type ItemHit = {
  itemId: number;
  code: string;
  name: string;
  type: string;
  baseUnit: string | null;
  scannedUnitRowId: number | null; // diisi bila ditemukan lewat barcode satuan
  scannedUnit: string | null;
  imageVersion: number | null;
  rank: "barcode" | "code" | "prefix" | "contains";
};

const include = { units: { include: { unit: true } }, image: { select: { updatedAt: true } } } as const;

/**
 * Pencarian item untuk layar transaksi dan daftar.
 * Urutan: barcode persis (satu hasil, untuk pemindaian) -> kode persis -> awalan kode/nama -> mengandung kata.
 */
export async function searchItems(raw: string, opts: { limit?: number; sellableOnly?: boolean } = {}): Promise<ItemHit[]> {
  const q = raw.trim().slice(0, 100);
  const limit = Math.min(Math.max(opts.limit ?? 20, 1), 50);
  if (!q) return [];
  const base = { active: true, ...(opts.sellableOnly ? { forSale: true } : {}) };

  type Row = NonNullable<Awaited<ReturnType<typeof loadOne>>>;
  const loadOne = (where: Prisma.ItemWhereInput) => prisma.item.findFirst({ where, include });
  const toHit = (it: Row, rank: ItemHit["rank"], scannedUnitRowId: number | null = null): ItemHit => {
    const baseUnit = it.units.find((u) => Number(u.conversion.toString()) === 1);
    const scanned = scannedUnitRowId ? it.units.find((u) => u.id === scannedUnitRowId) : undefined;
    return {
      itemId: it.id,
      code: it.code,
      name: it.name,
      type: it.type,
      baseUnit: baseUnit?.unit.name ?? null,
      scannedUnitRowId,
      scannedUnit: scanned?.unit.name ?? null,
      imageVersion: it.image ? it.image.updatedAt.getTime() : null,
      rank,
    };
  };

  // 1. barcode persis: hasil tunggal
  const byBarcode = await prisma.itemUnit.findUnique({ where: { barcode: q }, select: { id: true, itemId: true } });
  if (byBarcode) {
    const it = await loadOne({ ...base, id: byBarcode.itemId });
    if (it) return [toHit(it, "barcode", byBarcode.id)];
  }

  const hits: ItemHit[] = [];
  const seen = new Set<number>();

  // 2. kode persis (indeks unik dulu, baru tanpa membedakan huruf besar kecil)
  const exact =
    (await loadOne({ ...base, code: q })) ?? (await loadOne({ ...base, code: { equals: q, mode: "insensitive" } }));
  if (exact) {
    hits.push(toHit(exact, "code"));
    seen.add(exact.id);
  }

  // 3. awalan kode atau nama
  const like = { mode: "insensitive" as const };
  const prefix = await prisma.item.findMany({
    where: {
      ...base,
      id: { notIn: [...seen] },
      OR: [{ code: { startsWith: q, ...like } }, { name: { startsWith: q, ...like } }],
    },
    include,
    orderBy: [{ name: "asc" }, { id: "asc" }],
    take: limit - hits.length,
  });
  for (const it of prefix) {
    hits.push(toHit(it, "prefix"));
    seen.add(it.id);
  }

  // 4. mengandung kata (kode, nama, atau barcode satuan)
  if (hits.length < limit) {
    const contains = await prisma.item.findMany({
      where: {
        ...base,
        id: { notIn: [...seen] },
        OR: [
          { name: { contains: q, ...like } },
          { code: { contains: q, ...like } },
          { units: { some: { barcode: { contains: q, ...like } } } },
        ],
      },
      include,
      orderBy: [{ name: "asc" }, { id: "asc" }],
      take: limit - hits.length,
    });
    for (const it of contains) hits.push(toHit(it, "contains"));
  }
  return hits;
}