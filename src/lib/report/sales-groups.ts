// Penjualan per wilayah, laba kotor per nota, dan poin (2026-12-16, mengikuti daftar laporan iPOS).
// Susunan kolomnya buatan sendiri, belum dicocokkan dengan cetakan iPOS. Nilainya dari saleLines, jadi jumlahnya sama dengan laporan per item.
import { Prisma } from "../../generated/prisma/client";
import { pointBalances } from "../points/points";
import { branchTable, localText } from "./context";
import {
  contains,
  docRow,
  EXTRA,
  itemFilter,
  NONE,
  NOTE_VOID,
  numberFilter,
  partyFilter,
  SALE_FILTERS,
  SELL,
  warehouseFilter,
} from "./documents";
import { monthText } from "./format";
import { brandFilter, categoryFilter } from "./master";
import { MONEY, NOT_EMPTY, NOTE, RESULT, saleLines, SUMS } from "./sales-summary";
import { sqlReport, type SqlColumn } from "./sql-report";
import type { Filter, ReportCtx, ReportDef } from "./types";

const sql = Prisma.sql;
const none = Prisma.empty;
type Sql = Prisma.Sql;

const money = (field: string, header: string): SqlColumn => ({
  field,
  header: `${header} (Rp)`,
  kind: "money",
  sum: true,
});
const count = (field: string, header: string): SqlColumn => ({ field, header, kind: "qty", sum: true });
const MARGIN: SqlColumn = {
  field: "margin",
  header: "Margin (%)",
  kind: "qty",
  total: sql`ROUND(SUM(t."profit") * 100 / NULLIF(SUM(t."net"), 0), 2)`,
};

// ---------- WILAYAH ----------

const levelFilter: Filter = {
  type: "select",
  name: "tingkat",
  label: "Kelompokkan menurut",
  options: [
    { value: "wilayah", label: "Wilayah" },
    { value: "sub", label: "Sub wilayah" },
  ],
};
/** Menurut sub wilayah, pelanggan yang langsung di wilayah induk tetap tampil sebagai baris wilayah itu tanpa sub. */
function regionReport(byGoods: boolean): ReportDef {
  const goods = byGoods ? sql`, x."categoryId", x."brandId"` : none;
  return sqlReport({
    slug: byGoods ? "per-wilayah-jenis" : "per-wilayah",
    title: byGoods ? "Laporan Penjualan per Wilayah, Jenis, dan Merek" : "Laporan Penjualan per Wilayah",
    description: byGoods
      ? "Penjualan dan laba kotor tiap wilayah pelanggan, dirinci menurut jenis dan merek barang."
      : "Penjualan dan laba kotor menurut wilayah atau sub wilayah pelanggan.",
    time: "period",
    branch: true,
    unit: byGoods ? "baris" : "wilayah",
    filters: [levelFilter, partyFilter(SELL), categoryFilter, brandFilter, warehouseFilter, ...SALE_FILTERS],
    columns: [
      { field: "region", header: "Wilayah" },
      { field: "sub", header: "Sub wilayah" },
      ...(byGoods
        ? [
            { field: "category", header: "Jenis" },
            { field: "brand", header: "Merek" },
          ]
        : [count("docs", "Jumlah nota")]),
      ...MONEY,
    ],
    note: `${NOTE} Wilayah menurut data pelanggan saat ini.${byGoods ? "" : " Jumlah nota dikurangi nota yang dibatalkan; retur tidak mengurangi. Klik nama wilayah untuk melihat notanya."}`,
    extra: ["areaId"],
    order: sql`t."areaId" IS NULL, t."region", t."sub" NULLS FIRST, t."net" DESC, t."id"`,
    row: (r, ctx) =>
      byGoods
        ? {}
        : {
            href: `/laporan/penjualan/penjualan?${new URLSearchParams({
              ...Object.fromEntries(
                Object.entries(ctx.values).filter(([k, v]) => v && !["tingkat", "jenis", "merek"].includes(k)),
              ),
              dari: ctx.from,
              sampai: ctx.to,
              cabang: ctx.branches.length > 1 ? "semua" : String(ctx.branches[0]?.id ?? ""),
              wilayah: String(r.areaId ?? NONE),
            })}`,
          },
    query: (ctx) => {
      const area = ctx.values.tingkat === "sub" ? sql`r."id"` : sql`COALESCE(r."parentId", r."id")`;
      return sql`
        SELECT concat_ws(':', COALESCE(g."areaId", 0) ${byGoods ? sql`, COALESCE(g."categoryId", 0), COALESCE(g."brandId", 0)` : none}) AS "id", ${RESULT},
          COALESCE(u."name", a."name", 'Tanpa wilayah') AS "region", CASE WHEN u."id" IS NOT NULL THEN a."name" END AS "sub"
          ${byGoods ? sql`, COALESCE(c."name", 'Tanpa jenis') AS "category", COALESCE(m."name", 'Tanpa merek') AS "brand"` : none}
        FROM (
          SELECT ${area} AS "areaId" ${goods}, COUNT(DISTINCT x."docId") FILTER (WHERE NOT x."back" AND x."sign" = 1)
            - COUNT(DISTINCT x."docId") FILTER (WHERE NOT x."back" AND x."sign" = -1) AS "docs", ${SUMS}
          FROM (${saleLines(ctx)}) x LEFT JOIN "Region" r ON r."id" = x."regionId" GROUP BY 1 ${goods}
        ) g LEFT JOIN "Region" a ON a."id" = g."areaId" LEFT JOIN "Region" u ON u."id" = a."parentId"
          ${byGoods ? sql`LEFT JOIN "Category" c ON c."id" = g."categoryId" LEFT JOIN "Brand" m ON m."id" = g."brandId"` : none}
        WHERE ${NOT_EMPTY}`;
    },
  });
}

// ---------- LABA KOTOR ----------

const NOTE_PROFIT =
  "Hanya penjualan; retur tidak dikurangkan di sini. Nilai setelah semua diskon, tanpa pajak dan biaya lain. HPP adalah HPP saat barang dijual, jadi bisa berbeda dengan Laba Rugi yang memuat penyesuaian stok minus.";
const DAY = sql`CASE x."type" WHEN 'POS_SALE' THEN ${localText(sql`x."at"`, true, sql`x."tz"`)} ELSE ${localText(sql`x."at"`, false, sql`x."tz"`)} END`;
const PROFIT_HEAD: SqlColumn[] = [
  { field: "number", header: "Nomor" },
  { field: "day", header: "Tanggal", kind: "date" },
  { field: "branch", header: "Cabang", multi: true },
  { field: "party", header: "Pelanggan" },
];
const profitPerDoc = sqlReport({
  slug: "laba-nota",
  title: "Laporan Laba Kotor per Nota",
  description: "Nilai penjualan, HPP, dan laba kotor tiap nota kasir dan faktur.",
  time: "period",
  branch: true,
  filters: [numberFilter, partyFilter(SELL), warehouseFilter, ...SALE_FILTERS],
  columns: [
    ...PROFIT_HEAD,
    { field: "sales", header: "Sales" },
    money("net", "Penjualan"),
    money("cost", "HPP"),
    money("profit", "Laba kotor"),
    MARGIN,
  ],
  note: `${NOTE_VOID} ${NOTE_PROFIT}`,
  extra: EXTRA,
  order: sql`t."at", t."docId", t."sign" DESC`,
  row: docRow(SELL),
  query: (ctx) => sql`
    SELECT g.*, g."docId" || ':' || g."sign" AS "id", d."branchId", d."number", COALESCE(c."name", 'Umum') AS "party", g."net" - g."cost" AS "profit",
      ROUND((g."net" - g."cost") * 100 / NULLIF(g."net", 0), 2) AS "margin",
      (SELECT string_agg(s."name", ', ' ORDER BY ds."position") FROM "DocumentSales" ds JOIN "Salesperson" s ON s."id" = ds."salespersonId" WHERE ds."documentId" = d."id") AS "sales"
    FROM (
      SELECT x."docId", x."sign", x."type", x."at", x."branch", ${DAY} AS "day", SUM(x."net") AS "net", SUM(x."cost") AS "cost"
      FROM (${saleLines(ctx)}) x WHERE NOT x."back" GROUP BY x."docId", x."sign", x."type", x."at", x."tz", x."branch"
    ) g JOIN "Document" d ON d."id" = g."docId" LEFT JOIN "Customer" c ON c."id" = d."customerId"`,
});
const profitFilter: Filter = {
  type: "select",
  name: "laba",
  label: "Laba",
  all: "Semua",
  options: [
    { value: "rugi", label: "Rugi atau impas" },
    { value: "untung", label: "Untung" },
  ],
};
const profitPerLine = sqlReport({
  slug: "laba-rinci",
  title: "Laporan Laba Kotor per Barang Terjual",
  description:
    "Harga jual, HPP, dan laba kotor setiap barang di tiap nota, misalnya untuk mencari penjualan yang rugi.",
  time: "period",
  branch: true,
  filters: [
    numberFilter,
    itemFilter,
    categoryFilter,
    brandFilter,
    partyFilter(SELL),
    profitFilter,
    warehouseFilter,
    ...SALE_FILTERS,
  ],
  columns: [
    ...PROFIT_HEAD,
    { field: "code", header: "Kode barang" },
    { field: "item", header: "Nama barang" },
    { field: "amount", header: "Jumlah", kind: "qty" },
    { field: "unit", header: "Satuan" },
    { field: "price", header: "Harga (Rp)", kind: "money" },
    money("net", "Nilai bersih"),
    money("cost", "HPP"),
    money("profit", "Laba kotor"),
    MARGIN,
  ],
  note: `${NOTE_VOID} ${NOTE_PROFIT}`,
  extra: EXTRA,
  order: sql`t."at", t."docId", t."sign" DESC, t."lineNo", t."id"`,
  row: docRow(SELL),
  query: (ctx) => {
    const only = { rugi: sql`AND l."netTotal" <= l."cost"`, untung: sql`AND l."netTotal" > l."cost"` };
    return sql`
      SELECT x."lineId" || ':' || x."sign" AS "id", x."docId", x."sign", x."type", x."at", x."branch", d."branchId", l."lineNo", d."number", ${DAY} AS "day",
        COALESCE(c."name", 'Umum') AS "party", i."code", i."name" AS "item", x."sign" * l."qty" AS "amount", u."name" AS "unit", x."price", x."net", x."cost",
        x."net" - x."cost" AS "profit", ROUND((x."net" - x."cost") * 100 / NULLIF(x."net", 0), 2) AS "margin"
      FROM (${saleLines(ctx)}) x JOIN "DocumentLine" l ON l."id" = x."lineId" JOIN "Document" d ON d."id" = x."docId" JOIN "Item" i ON i."id" = x."itemId"
        JOIN "ItemUnit" iu ON iu."id" = x."itemUnitId" JOIN "Unit" u ON u."id" = iu."unitId" LEFT JOIN "Customer" c ON c."id" = x."customerId"
      WHERE NOT x."back" ${only[ctx.values.laba as keyof typeof only] ?? none}`;
  },
});

// ---------- POIN ----------

const pointSum = (type: Sql) => sql`COALESCE(SUM(m."points") FILTER (WHERE m."type" = ${type}), 0)`;
const pointQuery = (ctx: ReportCtx, month: Sql) => sql`
  SELECT m."customerId" || ':' || ${month} AS "id", c."code", c."name", ${month} AS "month",
    ${pointSum(sql`'EARN'`)} AS "earned", -${pointSum(sql`'PAY'`)} AS "paid", -${pointSum(sql`'REWARD'`)} AS "reward",
    ${pointSum(sql`'ADJUST'`)} AS "adjusted", SUM(m."points") AS "change"
  FROM ${branchTable(ctx)} JOIN "PointMovement" m ON m."branchId" = b."id" AND m."date" >= b."from" AND m."date" < b."until" JOIN "Customer" c ON c."id" = m."customerId"
  WHERE TRUE ${contains(ctx.values.pihak, sql`c."code"`, sql`c."name"`)} GROUP BY m."customerId", c."code", c."name", 4`;
const POINT_COLUMNS: SqlColumn[] = [
  count("earned", "Didapat"),
  count("paid", "Dipakai bayar"),
  count("reward", "Ditukar barang"),
  count("adjusted", "Koreksi"),
  count("change", "Perubahan"),
];
const NOTE_POINT =
  "Retur dan pembatalan sudah dikurangkan di kolomnya masing-masing. Poin yang hangus tidak dicatat sebagai gerakan, jadi tidak ada di kolom mana pun.";
const points = sqlReport({
  slug: "poin-pelanggan",
  title: "Laporan Poin Pelanggan",
  description: "Poin yang didapat dan dipakai tiap pelanggan di dalam periode, beserta sisanya sekarang.",
  time: "period",
  branch: true,
  unit: "pelanggan",
  filters: [partyFilter(SELL)],
  columns: [
    { field: "name", header: "Pelanggan" },
    { field: "code", header: "Kode" },
    ...POINT_COLUMNS,
    { field: "balance", header: "Sisa poin sekarang", kind: "qty" },
  ],
  note: `${NOTE_POINT} Sisa poin adalah saldo hari ini dari semua cabang, tanpa poin yang sudah hangus.`,
  order: sql`t."earned" DESC, t."name", t."id"`,
  query: (ctx) => sql`SELECT g.*, NULL::int AS "balance" FROM (${pointQuery(ctx, sql`''::text`)}) g`,
});
/** Sisa poin dihitung buku poin (masa berlaku), bukan oleh query. */
const pointReport: ReportDef = {
  ...points,
  rows: async (db, ctx, page) => {
    const rows = await points.rows(db, ctx, page);
    const left = await pointBalances(
      db,
      rows.map((r) => parseInt(r.id)),
    );
    return rows.map((r) => ({ ...r, cells: [...r.cells.slice(0, -1), String(left.get(parseInt(r.id)) ?? 0)] }));
  },
};
const pointsMonthly = sqlReport({
  slug: "poin-bulanan",
  title: "Laporan Poin per Bulan",
  description: "Poin yang didapat dan dipakai tiap pelanggan, dipisah per bulan.",
  time: "period",
  branch: true,
  filters: [partyFilter(SELL)],
  columns: [
    { field: "name", header: "Pelanggan" },
    { field: "code", header: "Kode" },
    { field: "month", header: "Bulan", label: monthText },
    ...POINT_COLUMNS,
  ],
  note: NOTE_POINT,
  order: sql`t."name", t."code", t."month"`,
  query: (ctx) => pointQuery(ctx, sql`to_char(m."date" AT TIME ZONE 'UTC' AT TIME ZONE b."tz", 'YYYY-MM')`),
});

export const REGION_BY_GOODS: ReportDef = { ...regionReport(true), kind: "Per Wilayah Per Jenis Per Merek" };
export const SALES_GROUP_REPORTS: ReportDef[] = [
  regionReport(false),
  REGION_BY_GOODS,
  profitPerDoc,
  profitPerLine,
  pointReport,
  pointsMonthly,
];
