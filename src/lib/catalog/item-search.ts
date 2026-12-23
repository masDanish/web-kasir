import { Prisma } from "../../generated/prisma/client";
import { prisma } from "../core/prisma";
import type { General, ItemRows } from "../core/app-settings";
import type { BasicType } from "./item";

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

/** Merek dan keterangan item di layar transaksi, bila dinyalakan di Pengaturan Umum. */
export const itemExtra = (
  i: { brand: { name: string } | null; description: string | null },
  g: Pick<General, "showBrand" | "showInfo">,
): string =>
  [g.showBrand && i.brand?.name, g.showInfo && i.description?.trim().slice(0, 80)].filter(Boolean).join(" · ");

/**
 * "Tampil baris item sesuai satuan": satu baris hasil pencarian untuk tiap satuan. Yang dipindai lewat barcode satuan
 * tetap satu baris, supaya langsung masuk daftar.
 */
export function rowsPerUnit<T extends { units: { id: number }[] }>(
  items: T[],
  mode: ItemRows,
  scanned: (item: T) => boolean,
  withUnit: (item: T, unitId: number) => T,
): T[] {
  if (mode === "ITEM") return items;
  return items.flatMap((i) => (scanned(i) || i.units.length < 2 ? [i] : i.units.map((u) => withUnit(i, u.id))));
}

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

export const ITEM_SORTS = { nama: "Nama", kode: "Kode", jenis: "Jenis", merek: "Merek" } as const;
export type ItemSort = keyof typeof ITEM_SORTS;
export type ItemListOptions = { type?: BasicType; sort?: ItemSort; desc?: boolean; sellable?: boolean };

const listWhere = (q: string, type?: BasicType, sellable = false) =>
  Prisma.sql`WHERE ${q ? Prisma.sql`i."id" IN ${containsIds(q)}` : Prisma.sql`TRUE`}
    ${type ? Prisma.sql`AND i."type" = ${type}::"ItemType"` : Prisma.empty}
    ${sellable ? Prisma.sql`AND i."active" AND i."forSale"` : Prisma.empty}`;

/** Jumlah item untuk daftar item (termasuk yang nonaktif). Kata kosong = semua. */
export async function countItems(q: string, type?: BasicType, sellable = false): Promise<number> {
  if (!q) return prisma.item.count({ where: { type, ...(sellable && { active: true, forSale: true }) } });
  const r = await prisma.$queryRaw<
    { n: number }[]
  >`SELECT COUNT(*)::int AS n FROM "Item" i ${listWhere(q, type, sellable)}`;
  return r[0].n;
}

/** Id item satu halaman daftar item, bawaannya urut nama. Kata kosong = semua; item tanpa jenis atau merek di akhir. */
export async function pageItemIds(
  q: string,
  skip: number,
  take: number,
  { type, sort = "nama", desc = false, sellable = false }: ItemListOptions = {},
): Promise<number[]> {
  const dir = desc ? Prisma.sql`DESC` : Prisma.sql`ASC`;
  const [join, order] = {
    nama: [Prisma.empty, Prisma.sql`i."name" ${dir}`],
    kode: [Prisma.empty, Prisma.sql`i."code" ${dir}`],
    jenis: [
      Prisma.sql`LEFT JOIN "Category" g ON g."id" = i."categoryId"`,
      Prisma.sql`g."name" ${dir} NULLS LAST, i."name"`,
    ],
    merek: [Prisma.sql`LEFT JOIN "Brand" g ON g."id" = i."brandId"`, Prisma.sql`g."name" ${dir} NULLS LAST, i."name"`],
  }[sort];
  const r = await prisma.$queryRaw<{ id: number }[]>`
    SELECT i."id" FROM "Item" i ${join} ${listWhere(q, type, sellable)}
    ORDER BY ${order}, i."id" LIMIT ${take} OFFSET ${skip}`;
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
  const limit = Math.min(Math.max(opts.limit ?? 20, 1), 100);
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
