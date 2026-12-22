// Laporan persediaan (Modul 8): stok minimum dan mutasi stok. Hanya membaca, dijumlahkan di database.
import { Prisma } from "../../generated/prisma/client";

const sql = Prisma.sql;
type Db = Pick<Prisma.TransactionClient, "$queryRaw">;
export type StockFilter = {
  branchId: number;
  warehouseId: number | null;
  categoryId: number | null;
  supplierId?: number | null;
  q: string;
  sort?: StockSort;
};
/** Urutan laporan persediaan: nama (bawaan), kode, kekurangan terbesar (stok minimum), nilai akhir terbesar (mutasi). */
export const STOCK_SORTS = {
  nama: "Nama barang",
  kode: "Kode barang",
  kurang: "Kekurangan terbesar",
  nilai: "Nilai akhir terbesar",
};
export type StockSort = keyof typeof STOCK_SORTS;
const orderBy = (f: StockFilter, own: Prisma.Sql | null) =>
  f.sort === "kode"
    ? sql`i."code", i."id"`
    : own && (f.sort === "kurang" || f.sort === "nilai")
      ? sql`${own}, i."name", i."id"`
      : sql`i."name", i."id"`;
type Page = { skip: number; take: number };

/** Saring item menurut kode, nama, dan jenis. Tanda % dan _ dari pengguna dicari apa adanya. */
function itemWhere(f: StockFilter) {
  const like = `%${f.q.replace(/[\\%_]/g, "\\$&")}%`;
  return sql`${f.q ? sql`AND (i."code" ILIKE ${like} OR i."name" ILIKE ${like})` : Prisma.empty} ${f.categoryId ? sql`AND i."categoryId" = ${f.categoryId}` : Prisma.empty} ${f.supplierId ? sql`AND i."supplierId" = ${f.supplierId}` : Prisma.empty}`;
}
const warehouseWhere = (f: StockFilter) =>
  sql`w."branchId" = ${f.branchId} ${f.warehouseId ? sql`AND w."id" = ${f.warehouseId}` : Prisma.empty}`;
const BASE_UNIT = sql`COALESCE((SELECT u."name" FROM "ItemUnit" iu JOIN "Unit" u ON u."id" = iu."unitId" WHERE iu."itemId" = i."id" AND iu."conversion" = 1 ORDER BY iu."id" LIMIT 1), '')`;

export type LowStockRow = {
  id: number;
  code: string;
  name: string;
  category: string | null;
  supplier: string | null;
  rack: string | null;
  unit: string;
  stock: string;
  minimum: string;
  short: string;
};

/**
 * Barang aktif yang stoknya di bawah atau tepat di stok minimum (satuan dasar), sama dengan iPOS. Barang tanpa batas minimum hanya muncul bila stoknya minus.
 * Barang dalam perjalanan antar cabang belum bisa dijual, jadi tidak dihitung.
 */
function lowStockSql(f: StockFilter) {
  return sql`
    SELECT i.*, COALESCE(b."qty", 0) AS "stock" FROM "Item" i
    LEFT JOIN (
      SELECT s."itemId", SUM(s."qty") AS "qty" FROM "StockBalance" s JOIN "Warehouse" w ON w."id" = s."warehouseId"
      WHERE NOT w."isTransit" AND ${warehouseWhere(f)} GROUP BY s."itemId"
    ) b ON b."itemId" = i."id"
    WHERE i."active" AND i."type" = 'GOODS' AND (COALESCE(b."qty", 0) < i."minStock" OR (i."minStock" > 0 AND COALESCE(b."qty", 0) = i."minStock")) ${itemWhere(f)}`;
}
export async function countLowStock(db: Db, f: StockFilter): Promise<number> {
  return (await db.$queryRaw<{ n: number }[]>`SELECT COUNT(*)::int AS n FROM (${lowStockSql(f)}) x`)[0].n;
}
export function listLowStock(db: Db, f: StockFilter, p: Page): Promise<LowStockRow[]> {
  return db.$queryRaw<LowStockRow[]>`
    SELECT i."id", i."code", i."name", c."name" AS "category", s."name" AS "supplier", i."rack", ${BASE_UNIT} AS "unit",
      i."stock"::text AS "stock", i."minStock"::text AS "minimum", (i."minStock" - i."stock")::text AS "short"
    FROM (${lowStockSql(f)}) i LEFT JOIN "Category" c ON c."id" = i."categoryId" LEFT JOIN "Supplier" s ON s."id" = i."supplierId"
    ORDER BY ${orderBy(f, f.sort === "kurang" ? sql`(i."minStock" - i."stock") DESC` : null)} LIMIT ${p.take} OFFSET ${p.skip}`;
}

type Amounts = {
  openQty: string;
  openValue: string;
  inQty: string;
  inValue: string;
  outQty: string;
  outValue: string;
  endQty: string;
  endValue: string;
};
export type MutationRow = Amounts & { id: number; code: string; name: string; unit: string };
export type MutationTotal = { n: number; openValue: string; inValue: string; outValue: string; endValue: string };
export type Period = { from: Date; toExclusive: Date };

/** Kolom tanggal disimpan UTC tanpa zona waktu; dikirim sebagai teks supaya zona waktu koneksi tidak ikut campur. */
const at = (d: Date) => sql`${d.toISOString().replace("Z", "")}::timestamp`;

/** Saldo awal, masuk, dan keluar per barang. Barang tanpa saldo dan tanpa pergerakan di periode itu tidak ikut. */
function mutationSql(f: StockFilter, p: Period) {
  return sql`
    SELECT i."id", i."code", i."name", x.*, x."openQty" + x."inQty" - x."outQty" AS "endQty", x."openValue" + x."inValue" - x."outValue" AS "endValue"
    FROM (
      SELECT m."itemId",
        COALESCE(SUM(m."qty") FILTER (WHERE m."date" < ${at(p.from)}), 0) AS "openQty",
        COALESCE(SUM(m."value") FILTER (WHERE m."date" < ${at(p.from)}), 0) AS "openValue",
        COALESCE(SUM(m."qty") FILTER (WHERE m."date" >= ${at(p.from)} AND m."qty" >= 0), 0) AS "inQty",
        COALESCE(SUM(m."value") FILTER (WHERE m."date" >= ${at(p.from)} AND m."qty" >= 0), 0) AS "inValue",
        COALESCE(SUM(-m."qty") FILTER (WHERE m."date" >= ${at(p.from)} AND m."qty" < 0), 0) AS "outQty",
        COALESCE(SUM(-m."value") FILTER (WHERE m."date" >= ${at(p.from)} AND m."qty" < 0), 0) AS "outValue",
        COUNT(*) FILTER (WHERE m."date" >= ${at(p.from)}) AS "moves"
      FROM "StockMovement" m JOIN "Warehouse" w ON w."id" = m."warehouseId"
      WHERE ${warehouseWhere(f)} AND m."date" < ${at(p.toExclusive)}
      GROUP BY m."itemId"
    ) x JOIN "Item" i ON i."id" = x."itemId"
    WHERE (x."moves" > 0 OR x."openQty" <> 0 OR x."openValue" <> 0) ${itemWhere(f)}`;
}
export async function totalMutation(db: Db, f: StockFilter, p: Period): Promise<MutationTotal> {
  return (
    await db.$queryRaw<MutationTotal[]>`
    SELECT COUNT(*)::int AS n, COALESCE(SUM("openValue"), 0)::text AS "openValue", COALESCE(SUM("inValue"), 0)::text AS "inValue",
      COALESCE(SUM("outValue"), 0)::text AS "outValue", COALESCE(SUM("endValue"), 0)::text AS "endValue"
    FROM (${mutationSql(f, p)}) t`
  )[0];
}
export function listMutation(db: Db, f: StockFilter, p: Period, page: Page): Promise<MutationRow[]> {
  return db.$queryRaw<MutationRow[]>`
    SELECT i."id", i."code", i."name", ${BASE_UNIT} AS "unit", i."openQty"::text AS "openQty", i."openValue"::text AS "openValue", i."inQty"::text AS "inQty", i."inValue"::text AS "inValue",
      i."outQty"::text AS "outQty", i."outValue"::text AS "outValue", i."endQty"::text AS "endQty", i."endValue"::text AS "endValue"
    FROM (${mutationSql(f, p)}) i ORDER BY ${orderBy(f, f.sort === "nilai" ? sql`i."endValue" DESC` : null)} LIMIT ${page.take} OFFSET ${page.skip}`;
}
