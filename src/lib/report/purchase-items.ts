// Rekap pembelian per barang, bisa dikelompokkan menurut jenis atau supplier (2026-12-16, mengikuti daftar laporan iPOS).
import { Prisma } from "../../generated/prisma/client";
import { localText } from "./context";
import {
  BUY,
  contains,
  creatorFilter,
  DEPOSIT,
  docEvents,
  docMoney,
  itemFilter,
  partyFilter,
  warehouseFilter,
} from "./documents";
import { brandFilter, categoryFilter } from "./master";
import { sqlReport, type SqlColumn } from "./sql-report";

const sql = Prisma.sql;
const none = Prisma.empty;
const money = (field: string, header: string): SqlColumn => ({
  field,
  header: `${header} (Rp)`,
  kind: "money",
  sum: true,
});

const GROUPS = {
  barang: { label: "Barang", id: sql`0`, name: sql`NULL::text` },
  jenis: {
    label: "Jenis, lalu barang",
    id: sql`COALESCE(i."categoryId", 0)`,
    name: sql`COALESCE(c."name", 'Tanpa jenis')`,
  },
  supplier: { label: "Supplier, lalu barang", id: sql`p."id"`, name: sql`p."name"` },
};

export const purchasePerItem = sqlReport({
  slug: "per-item",
  title: "Laporan Pembelian per Item",
  description: "Jumlah dan nilai yang dibeli serta diretur untuk tiap barang, bisa dikelompokkan menurut supplier.",
  time: "period",
  branch: true,
  filters: [
    {
      type: "select",
      name: "kelompok",
      label: "Kelompokkan menurut",
      options: Object.entries(GROUPS).map(([value, g]) => ({ value, label: g.label })),
    },
    itemFilter,
    categoryFilter,
    brandFilter,
    {
      type: "select",
      name: "tipe",
      label: "Tipe barang",
      all: "Semua tipe",
      options: [
        { value: "GOODS", label: "Barang" },
        { value: "SERVICE", label: "Jasa" },
        { value: "ASSEMBLY", label: "Rakitan" },
        { value: "NON_INVENTORY", label: "Non inventory" },
      ],
    },
    partyFilter(BUY),
    warehouseFilter,
  ],
  columns: [
    { field: "code", header: "Kode barang" },
    { field: "name", header: "Nama barang" },
    { field: "group", header: "Kelompok" },
    { field: "unit", header: "Satuan" },
    { field: "bought", header: "Dibeli", kind: "qty" },
    { field: "returned", header: "Diretur", kind: "qty" },
    money("gross", "Pembelian"),
    money("refund", "Retur"),
    money("net", "Pembelian bersih"),
    { field: "average", header: "Rata-rata per satuan (Rp)", kind: "money" },
  ],
  note: "Jumlah dalam satuan dasar. Nilai setelah semua diskon, tanpa pajak dan biaya lain. Pembatalan mengurangi di tanggal batalnya. Rata-rata dihitung dari pembeliannya saja, tanpa retur.",
  order: sql`t."group" NULLS FIRST, t."net" DESC, t."name", t."id"`,
  query: ({ values: v, ...ctx }) => {
    const group = GROUPS[v.kelompok as keyof typeof GROUPS] ?? GROUPS.barang;
    const n = (column: Prisma.Sql, value: string) => (value ? sql`AND ${column} = ${Number(value)}` : none);
    return sql`
      SELECT g."itemId" || ':' || g."groupId" AS "id", i."code", i."name", g."group", g."bought", g."returned", g."gross", g."refund",
        g."gross" - g."refund" AS "net", ROUND(g."gross" / NULLIF(g."bought", 0), 2) AS "average",
        (SELECT u."name" FROM "ItemUnit" iu JOIN "Unit" u ON u."id" = iu."unitId" WHERE iu."itemId" = i."id" AND iu."conversion" = 1 ORDER BY iu."id" LIMIT 1) AS "unit"
      FROM (
        SELECT x."itemId", x."groupId", x."group",
          COALESCE(SUM(x."qty") FILTER (WHERE NOT x."back"), 0) AS "bought", COALESCE(SUM(x."qty") FILTER (WHERE x."back"), 0) AS "returned",
          COALESCE(SUM(x."net") FILTER (WHERE NOT x."back"), 0) AS "gross", COALESCE(SUM(x."net") FILTER (WHERE x."back"), 0) AS "refund"
        FROM (
          SELECT l."itemId", ${group.id} AS "groupId", ${group.name} AS "group", d."type" = 'PURCHASE_RETURN' AS "back",
            e."sign" * l."qty" * l."conversion" AS "qty", e."sign" * l."netTotal" AS "net"
          FROM ${docEvents({ ...ctx, values: v }, ["PURCHASE", "PURCHASE_RETURN"])} e JOIN "Document" d ON d."id" = e."docId" JOIN "DocumentLine" l ON l."documentId" = d."id"
            JOIN "Item" i ON i."id" = l."itemId" LEFT JOIN "Category" c ON c."id" = i."categoryId" JOIN "Supplier" p ON p."id" = d."supplierId"
          WHERE TRUE ${contains(v.barang, sql`i."code"`, sql`i."name"`)} ${contains(v.pihak, sql`p."code"`, sql`p."name"`)}
            ${n(sql`i."categoryId"`, v.jenis)} ${n(sql`i."brandId"`, v.merek)} ${n(sql`d."warehouseId"`, v.gudang)}
            ${v.tipe ? sql`AND i."type" = ${v.tipe}::"ItemType"` : none}
        ) x GROUP BY 1, 2, 3
      ) g JOIN "Item" i ON i."id" = g."itemId" WHERE g."bought" <> 0 OR g."returned" <> 0 OR g."gross" <> 0 OR g."refund" <> 0`;
  },
});

/**
 * Rekap pembelian per hari seperti Laporan Pembelian Harian di iPOS: jumlah faktur, total, dan cara bayarnya.
 * Tunai = uang yang dibayar saat faktur diposting (tunai atau bank), Kredit = sisanya yang menjadi hutang setelah DP.
 */
export const purchaseDaily = sqlReport({
  slug: "harian",
  title: "Laporan Pembelian Harian",
  description: "Jumlah faktur, total pembelian, bayar tunai, dan kredit per hari.",
  time: "period",
  branch: true,
  filters: [partyFilter(BUY), warehouseFilter, creatorFilter(["PURCHASE"])],
  columns: [
    { field: "day", header: "Tanggal", kind: "date" },
    { field: "branch", header: "Cabang", multi: true },
    { field: "docs", header: "Jumlah faktur", kind: "qty", sum: true },
    money("total", "Total pembelian"),
    money("deposit", "Potong DP"),
    money("paid", "Bayar tunai"),
    money("credit", "Kredit"),
  ],
  note: "Faktur yang dibatalkan dihitung minus di tanggal batalnya. Pelunasan hutang sesudahnya tidak termasuk; lihat laporan hutang.",
  order: sql`t."day", t."branch"`,
  query: ({ values: v, ...ctx }) => sql`
    SELECT x."day" || ':' || x."branch" AS "id", x."day", x."branch", SUM(x."sign") AS "docs", SUM(x."total") AS "total",
      SUM(x."deposit") AS "deposit", SUM(x."paid") AS "paid", SUM(x."total" - x."deposit" - x."paid") AS "credit"
    FROM (
      SELECT ${localText(sql`e."at"`, false, sql`e."tz"`)} AS "day", e."branch", e."sign",
        e."sign" * d."total" AS "total", e."sign" * ${DEPOSIT} AS "deposit", e."sign" * ${docMoney("OUT")} AS "paid"
      FROM ${docEvents({ ...ctx, values: v }, ["PURCHASE"])} e JOIN "Document" d ON d."id" = e."docId" JOIN "Supplier" p ON p."id" = d."supplierId"
      WHERE TRUE ${contains(v.pihak, sql`p."code"`, sql`p."name"`)}
        ${v.gudang ? sql`AND d."warehouseId" = ${Number(v.gudang)}` : none}
        ${v.pembuat ? sql`AND d."userId" = ${Number(v.pembuat)}` : none}
    ) x GROUP BY x."day", x."branch"`,
});
