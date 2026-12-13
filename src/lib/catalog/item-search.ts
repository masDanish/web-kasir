import { Prisma } from "../../generated/prisma/client";
import { prisma } from "../core/prisma";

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

/** Karakter khusus LIKE (% _ \\) dicari apa adanya. */
const likeText = (q: string) => q.replace(/[\\%_]/g, "\\$&");

/**
 * Id item yang kode, nama, atau barcode satuannya mengandung kata.
 * Sengaja UNION, bukan OR: OR lintas tabel membuat PostgreSQL membaca seluruh tabel dan mengabaikan indeks trigram.
 */
function containsIds(q: string): Prisma.Sql {
  const p = `%${likeText(q)}%`;
  return Prisma.sql`(
    SELECT "id" FROM "Item" WHERE "code" ILIKE ${p} OR "name" ILIKE ${p}
    UNION
    SELECT "itemId" FROM "ItemUnit" WHERE "barcode" ILIKE ${p})`;
}

/** Jumlah item untuk daftar item (termasuk yang nonaktif). Kata kosong = semua. */
export async function countItems(q: string): Promise<number> {
  if (!q) return prisma.item.count();
  const r = await prisma.$queryRaw<{ n: number }[]>`SELECT COUNT(*)::int AS n FROM ${containsIds(q)} c`;
  return r[0].n;
}

/** Id item satu halaman daftar item, urut nama. Kata kosong = semua. */
export async function pageItemIds(q: string, skip: number, take: number): Promise<number[]> {
  const where = q ? Prisma.sql`WHERE "id" IN ${containsIds(q)}` : Prisma.empty;
  const r = await prisma.$queryRaw<{ id: number }[]>`
    SELECT "id" FROM "Item" ${where} ORDER BY "name", "id" LIMIT ${take} OFFSET ${skip}`;
  return r.map((x) => x.id);
}

/**
 * Pencarian item untuk layar transaksi dan daftar.
 * Urutan: barcode persis (satu hasil, untuk pemindaian) -> kode persis -> awalan kode/nama -> mengandung kata.
 */
export async function searchItems(
  raw: string,
  opts: { limit?: number; sellableOnly?: boolean } = {},
): Promise<ItemHit[]> {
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

  const text = likeText(q);
  const baseSql = opts.sellableOnly ? Prisma.sql`"active" AND "forSale"` : Prisma.sql`"active"`;
  const found: { id: number; rank: ItemHit["rank"] }[] = [];
  const add = (rows: { id: number }[], rank: ItemHit["rank"]) => {
    for (const r of rows) found.push({ id: r.id, rank });
  };
  const notSeen = () =>
    found.length > 0 ? Prisma.sql`AND "id" NOT IN (${Prisma.join(found.map((f) => f.id))})` : Prisma.empty;

  // 2. kode persis (sama huruf besar kecilnya didahulukan)
  add(
    await prisma.$queryRaw<{ id: number }[]>`
      SELECT "id" FROM "Item" WHERE ${baseSql} AND "code" ILIKE ${text}
      ORDER BY ("code" = ${q}) DESC, "id" LIMIT 1`,
    "code",
  );

  // 3. awalan kode atau nama
  if (found.length < limit) {
    add(
      await prisma.$queryRaw<{ id: number }[]>`
        SELECT "id" FROM "Item"
        WHERE ${baseSql} AND ("code" ILIKE ${`${text}%`} OR "name" ILIKE ${`${text}%`}) ${notSeen()}
        ORDER BY "name", "id" LIMIT ${limit - found.length}`,
      "prefix",
    );
  }

  // 4. mengandung kata (kode, nama, atau barcode satuan)
  if (found.length < limit) {
    add(
      await prisma.$queryRaw<{ id: number }[]>`
        SELECT "id" FROM "Item"
        WHERE ${baseSql} AND "id" IN ${containsIds(q)} ${notSeen()}
        ORDER BY "name", "id" LIMIT ${limit - found.length}`,
      "contains",
    );
  }
  if (found.length === 0) return [];

  const items = await prisma.item.findMany({ where: { id: { in: found.map((f) => f.id) } }, include });
  const byId = new Map(items.map((it) => [it.id, it]));
  return found.flatMap((f) => {
    const it = byId.get(f.id);
    return it ? [toHit(it, f.rank)] : [];
  });
}
