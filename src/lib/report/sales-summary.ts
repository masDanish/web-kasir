// Rekap penjualan per barang dan per supplier: terjual, diretur, HPP, dan laba kotor.
// Sumbernya kejadian dokumen yang sama dengan laporan penjualan dan retur, jadi jumlahnya sama dengan kedua laporan itu.
import { Prisma } from "../../generated/prisma/client";
import {
  contains,
  docEvents,
  itemFilter,
  partyFilter,
  regionWhere,
  SALE_FILTERS,
  SELL,
  warehouseFilter,
} from "./documents";
import { brandFilter, categoryFilter } from "./master";
import { idsWhere } from "./parts";
import { sqlReport, type SqlColumn } from "./sql-report";
import type { Filter, ReportCtx, ReportDef } from "./types";

const sql = Prisma.sql;
const none = Prisma.empty;
const NO_SUPPLIER = "tanpa";

const supplierFilter: Filter = {
  type: "select",
  name: "supplier",
  label: "Supplier utama",
  all: "Semua supplier",
  options: async (db) => [
    { value: NO_SUPPLIER, label: "Tanpa supplier" },
    ...(
      await db.supplier.findMany({
        select: { id: true, code: true, name: true },
        orderBy: [{ name: "asc" }, { id: "asc" }],
      })
    ).map((s) => ({ value: String(s.id), label: `${s.name} (${s.code})` })),
  ],
};
const sortFilter = (name: string): Filter => ({
  type: "select",
  name: "urut",
  label: "Urutkan",
  options: [
    { value: "nilai", label: "Penjualan terbesar" },
    { value: "laba", label: "Laba kotor terbesar" },
    { value: "nama", label: name },
  ],
});
const order = ({ values }: ReportCtx) =>
  values.urut === "nama"
    ? sql`t."name", t."id"`
    : values.urut === "laba"
      ? sql`t."profit" DESC, t."name", t."id"`
      : sql`t."net" DESC, t."name", t."id"`;

/** Baris barang dari penjualan dan retur di periode laporan; retur dan pembatalan bertanda minus. */
export function saleLines({ values: v, ...ctx }: ReportCtx) {
  const n = (column: Prisma.Sql, value: string) => (value ? sql`AND ${column} = ${Number(value)}` : none);
  return sql`
    SELECT l."id" AS "lineId", l."itemId", l."itemUnitId", l."price", d."id" AS "docId", d."type", e."at", e."tz", e."branch", e."sign",
      i."supplierId", i."categoryId", i."brandId", p."id" AS "customerId", p."regionId", (d."type" = 'SALES_RETURN') AS "back",
      e."sign" * l."qty" * l."conversion" AS "qty", e."sign" * l."netTotal" AS "net", e."sign" * l."cost" AS "cost"
    FROM ${docEvents({ ...ctx, values: v }, ["SALE", "POS_SALE", "SALES_RETURN"])} e JOIN "Document" d ON d."id" = e."docId"
      LEFT JOIN "Document" s ON s."id" = d."sourceId" AND d."type" = 'SALES_RETURN'
      JOIN "DocumentLine" l ON l."documentId" = d."id" JOIN "Item" i ON i."id" = l."itemId"
      LEFT JOIN "Customer" p ON p."id" = d."customerId"
    WHERE TRUE ${contains(v.pihak ?? "", sql`p."code"`, sql`p."name"`)} ${contains(v.barang ?? "", sql`i."code"`, sql`i."name"`)}
      ${contains(v.nomor ?? "", sql`d."number"`)} ${regionWhere(v.wilayah)}
      ${idsWhere(sql`i."categoryId"`, v.jenis)} ${n(sql`i."brandId"`, v.merek)} ${n(sql`d."warehouseId"`, v.gudang)}
      ${v.supplier === NO_SUPPLIER ? sql`AND i."supplierId" IS NULL` : n(sql`i."supplierId"`, v.supplier)}
      ${v.macam ? sql`AND COALESCE(s."type", d."type") = ${v.macam}::"DocType"` : none}
      ${n(sql`COALESCE(s."userId", d."userId")`, v.pembuat)}
      ${v.sales ? sql`AND EXISTS (SELECT 1 FROM "DocumentSales" ds WHERE ds."documentId" = d."id" AND ds."salespersonId" = ${Number(v.sales)})` : none}`;
}
export const SUMS = sql`
  COALESCE(SUM(x."qty") FILTER (WHERE NOT x."back"), 0) AS "sold", COALESCE(SUM(x."qty") FILTER (WHERE x."back"), 0) AS "returned",
  COALESCE(SUM(x."net") FILTER (WHERE NOT x."back"), 0) AS "gross", COALESCE(SUM(x."net") FILTER (WHERE x."back"), 0) AS "refund",
  SUM(CASE WHEN x."back" THEN -x."cost" ELSE x."cost" END) AS "cost"`;
/** Barang yang semua transaksinya saling meniadakan di periode itu tidak perlu ditampilkan. */
export const NOT_EMPTY = sql`(g."sold" <> 0 OR g."returned" <> 0 OR g."gross" <> 0 OR g."refund" <> 0 OR g."cost" <> 0)`;
export const RESULT = sql`g.*, g."gross" - g."refund" AS "net", g."gross" - g."refund" - g."cost" AS "profit",
  ROUND((g."gross" - g."refund" - g."cost") * 100 / NULLIF(g."gross" - g."refund", 0), 2) AS "margin"`;

const money = (field: string, header: string): SqlColumn => ({
  field,
  header: `${header} (Rp)`,
  kind: "money",
  sum: true,
});
export const MONEY: SqlColumn[] = [
  money("gross", "Penjualan"),
  money("refund", "Retur"),
  money("net", "Penjualan bersih"),
  money("cost", "HPP"),
  money("profit", "Laba kotor"),
  {
    field: "margin",
    header: "Margin (%)",
    kind: "qty",
    total: sql`ROUND(SUM(t."profit") * 100 / NULLIF(SUM(t."net"), 0), 2)`,
  },
];
export const NOTE =
  "Nilai sudah dikurangi diskon baris dan diskon nota, tanpa pajak dan biaya lain. Pembatalan dikurangkan di tanggal pembatalannya. HPP sudah dikurangi HPP barang yang diretur; penyesuaian HPP karena stok minus tidak termasuk, adanya di jurnal Penyesuaian HPP.";

export const SALES_SUMMARY_REPORTS: ReportDef[] = [
  sqlReport({
    slug: "per-item",
    title: "Laporan Penjualan per Item",
    description: "Jumlah terjual dan diretur, nilai penjualan, HPP, dan laba kotor tiap barang.",
    time: "period",
    branch: true,
    unit: "barang",
    filters: [
      itemFilter,
      categoryFilter,
      brandFilter,
      supplierFilter,
      partyFilter(SELL),
      warehouseFilter,
      ...SALE_FILTERS,
      sortFilter("Nama barang"),
    ],
    columns: [
      { field: "code", header: "Kode barang" },
      { field: "name", header: "Nama barang" },
      { field: "unit", header: "Satuan" },
      { field: "sold", header: "Terjual", kind: "qty" },
      { field: "returned", header: "Diretur", kind: "qty" },
      ...MONEY,
    ],
    note: `${NOTE} Jumlah dalam satuan dasar. Barang rakitan dihitung sebagai rakitannya, bukan komponennya.`,
    order,
    query: (ctx) => sql`
      SELECT g."itemId"::text AS "id", i."code", i."name", ${RESULT},
        (SELECT u."name" FROM "ItemUnit" iu JOIN "Unit" u ON u."id" = iu."unitId" WHERE iu."itemId" = i."id" AND iu."conversion" = 1 ORDER BY iu."id" LIMIT 1) AS "unit"
      FROM (SELECT x."itemId", ${SUMS} FROM (${saleLines(ctx)}) x GROUP BY x."itemId") g JOIN "Item" i ON i."id" = g."itemId"
      WHERE ${NOT_EMPTY}`,
  }),
  sqlReport({
    slug: "per-supplier",
    title: "Laporan Penjualan per Supplier",
    description: "Penjualan, HPP, dan laba kotor dikelompokkan menurut supplier utama barangnya.",
    time: "period",
    branch: true,
    unit: "supplier",
    filters: [
      supplierFilter,
      categoryFilter,
      brandFilter,
      partyFilter(SELL),
      warehouseFilter,
      ...SALE_FILTERS,
      sortFilter("Nama supplier"),
    ],
    columns: [
      { field: "name", header: "Supplier" },
      { field: "code", header: "Kode" },
      { field: "items", header: "Jumlah barang", kind: "qty" },
      ...MONEY,
    ],
    note: `${NOTE} Dikelompokkan menurut supplier utama di master barang saat ini, bukan supplier asal pembeliannya. Klik nama supplier untuk melihat barangnya.`,
    extra: ["supplierId"],
    order,
    row: (r, ctx) => {
      const same = Object.entries(ctx.values).filter(([, v]) => v);
      const q = new URLSearchParams({
        ...Object.fromEntries(same),
        dari: ctx.from,
        sampai: ctx.to,
        cabang: ctx.branches.length > 1 ? "semua" : String(ctx.branches[0]?.id ?? ""),
        supplier: String(r.supplierId ?? NO_SUPPLIER),
      });
      return { href: `/laporan/penjualan/per-item?${q}` };
    },
    query: (ctx) => sql`
      SELECT COALESCE(g."supplierId", 0)::text AS "id", s."code", COALESCE(s."name", 'Tanpa supplier') AS "name", ${RESULT}
      FROM (
        SELECT g."supplierId", COUNT(*) AS "items", SUM(g."gross") AS "gross", SUM(g."refund") AS "refund", SUM(g."cost") AS "cost"
        FROM (SELECT x."itemId", x."supplierId", ${SUMS} FROM (${saleLines(ctx)}) x GROUP BY x."itemId", x."supplierId") g
        WHERE ${NOT_EMPTY} GROUP BY g."supplierId"
      ) g LEFT JOIN "Supplier" s ON s."id" = g."supplierId"`,
  }),
];
