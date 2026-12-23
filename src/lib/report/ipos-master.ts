// Menu Laporan > Master di iPOS: Daftar Item (lima susunan), Daftar Item Multi Harga, Supplier, Pelanggan, dan Sales.
import { Prisma } from "../../generated/prisma/client";
import { between } from "./context";
import { warehouseFilter } from "./documents";
import { brandFilter } from "./master";
import {
  BASE_UNIT,
  categoryRange,
  col,
  customerRange,
  inUnits,
  itemRange,
  salesRange,
  sorting,
  supplierRange,
  UNITS,
} from "./parts";
import { sqlReport, type SqlColumn } from "./sql-report";
import type { Filter, ReportCtx, ReportDef, ReportMenu } from "./types";

const sql = Prisma.sql;
const none = Prisma.empty;

const itemSort = sorting({
  kode: ["Kode Item", sql`t."code"`],
  nama: ["Nama Item", sql`t."name"`],
  jenis: ["Jenis", sql`t."category"`],
});
const emptyStock: Filter = {
  type: "select",
  name: "kosong",
  label: "Barang berstok kosong",
  all: "Ditampilkan",
  options: [{ value: "tidak", label: "Tidak ditampilkan" }],
};
/** Stok gudang cabang yang dipilih, tanpa barang dalam perjalanan. */
const STOCK = (
  ctx: ReportCtx,
) => sql`COALESCE((SELECT SUM(s."qty") FROM "StockBalance" s JOIN "Warehouse" w ON w."id" = s."warehouseId"
  WHERE s."itemId" = i."id" AND NOT w."isTransit" AND w."branchId" = ANY(${ctx.branches.map((b) => b.id)})
    ${ctx.values.gudang ? sql`AND w."id" = ${Number(ctx.values.gudang)}` : none}), 0)`;
const itemWhere = ({
  values: v,
}: ReportCtx) => sql`i."active" ${between(v, "item", sql`i."code"`)} ${between(v, "jns", sql`c."name"`)}
  ${between(v, "supp", sql`s."code"`)} ${v.merek ? sql`AND i."brandId" = ${Number(v.merek)}` : none}`;
const FROM = sql`FROM "Item" i LEFT JOIN "Category" c ON c."id" = i."categoryId" LEFT JOIN "Brand" m ON m."id" = i."brandId" LEFT JOIN "Supplier" s ON s."id" = i."supplierId"`;
/** Jasa dan rakitan tidak punya stok, jadi ikut tersembunyi bila yang kosong tidak ditampilkan. */
const stockWhere = (v: Record<string, string>) => (v.kosong ? sql`WHERE x."stock" <> 0` : none);
const NOTE =
  "Hanya barang aktif. Stok adalah stok sekarang di gudang cabang yang dipilih, tanpa barang dalam perjalanan.";
const itemRow = (r: Record<string, string | number | null>, ctx: ReportCtx) => ({
  href: ctx.can("item.update") ? `/item/${r.itemId}/ubah` : undefined,
});

const CODE = col("code", "Kode Item");
const NAME = col("name", "Nama Item");
const CATEGORY = col("category", "Jenis");
const RACK = col("rack", "Rak");
const QTY = col("stock", "Stok", "qty");
const UNIT = col("unit", "Satuan");
const COST = col("cost", "Harga Pokok", "money");
const PRICE = col("price", "Harga Jual", "money");

function itemList(slug: string, kind: string, columns: SqlColumn[], more: Pick<ReportDef, "layout"> = {}): ReportDef {
  return sqlReport({
    slug,
    kind,
    title: "Daftar Item",
    description: `Daftar barang beserta stoknya, susunan "${kind}".`,
    time: "none",
    branch: true,
    unit: "item",
    filters: [itemRange, categoryRange, supplierRange, brandFilter, warehouseFilter, ...itemSort.filters, emptyStock],
    columns,
    note: `${NOTE} Harga jual adalah harga level 1 untuk satuan dasar.`,
    extra: ["itemId", "units", "imageAt"],
    order: (ctx) => sql`${itemSort.order(ctx)}, t."code"`,
    row: (r, ctx) => ({
      ...itemRow(r, ctx),
      image: { itemId: Number(r.itemId), version: r.imageAt === null ? null : Number(r.imageAt) },
    }),
    query: (ctx) => sql`
      SELECT * FROM (
        SELECT i."id"::text AS "id", i."id" AS "itemId", i."code", i."name", c."name" AS "category", m."name" AS "brand", i."rack", s."code" AS "supplier",
          i."description" AS "note", i."minStock", i."costPrice" AS "cost", ${STOCK(ctx)} AS "stock", ${BASE_UNIT} AS "unit", ${UNITS} AS "units",
          (SELECT iu."barcode" FROM "ItemUnit" iu WHERE iu."itemId" = i."id" AND iu."conversion" = 1 ORDER BY iu."id" LIMIT 1) AS "barcode",
          COALESCE((SELECT p."price" FROM "ItemPrice" p JOIN "ItemUnit" iu ON iu."id" = p."itemUnitId"
            WHERE iu."itemId" = i."id" AND iu."conversion" = 1 AND p."level" = 1 ORDER BY p."minQty", iu."id" LIMIT 1), 0) AS "price",
          (SELECT floor(extract(epoch FROM g."updatedAt") * 1000)::bigint FROM "ItemImage" g WHERE g."itemId" = i."id") AS "imageAt"
        ${FROM} WHERE ${itemWhere(ctx)}
      ) x ${stockWhere(ctx.values)}`,
    ...more,
  });
}

// ---------- MULTI HARGA ----------

const PRICE_KINDS = {
  satu: { label: "Satu Harga", where: sql`iu."conversion" = 1 AND p."level" = 1 AND p."minQty" <= 1` },
  satuan: { label: "Satuan", where: sql`p."level" = 1 AND p."minQty" <= 1` },
  jumlah: { label: "Jumlah", where: sql`p."level" = 1 AND iu."conversion" = 1` },
  level: { label: "Level Harga", where: sql`p."minQty" <= 1 AND iu."conversion" = 1` },
};
const multiPrice = sqlReport({
  slug: "daftar-multi-harga",
  title: "Daftar Item Multi Harga",
  description: "Harga jual tiap barang menurut satuan, batas jumlah, atau level harga.",
  time: "none",
  branch: true,
  unit: "harga",
  filters: [
    itemRange,
    categoryRange,
    supplierRange,
    warehouseFilter,
    {
      type: "select",
      name: "harga",
      label: "Tipe harga jual",
      options: Object.entries(PRICE_KINDS).map(([value, k]) => ({ value, label: k.label })),
    },
    ...itemSort.filters,
    emptyStock,
  ],
  columns: [
    CODE,
    NAME,
    CATEGORY,
    QTY,
    UNIT,
    col("minQty", "Mulai Jumlah", "qty"),
    col("level", "Level", "qty"),
    COST,
    PRICE,
  ],
  note: `${NOTE} Stok ditulis dalam satuan harganya. Harga pokok adalah harga pokok master dikali isi satuannya.`,
  extra: ["itemId"],
  order: (ctx) => sql`${itemSort.order(ctx)}, t."code", t."conversion", t."level", t."minQty", t."id"`,
  row: itemRow,
  query: (ctx) => sql`
    SELECT * FROM (
      SELECT p."id"::text AS "id", i."id" AS "itemId", i."code", i."name", c."name" AS "category", u."name" AS "unit", iu."conversion", p."minQty", p."level",
        ROUND(i."costPrice" * iu."conversion", 2) AS "cost", p."price", ROUND(${STOCK(ctx)} / iu."conversion", 4) AS "stock"
      ${FROM} JOIN "ItemUnit" iu ON iu."itemId" = i."id" JOIN "Unit" u ON u."id" = iu."unitId" JOIN "ItemPrice" p ON p."itemUnitId" = iu."id"
      WHERE ${itemWhere(ctx)} AND ${(PRICE_KINDS[ctx.values.harga as keyof typeof PRICE_KINDS] ?? PRICE_KINDS.satu).where}
    ) x ${stockWhere(ctx.values)}`,
});

// ---------- SUPPLIER, PELANGGAN, SALES ----------

const partySort = sorting({
  kode: ["Kode", sql`t."code"`],
  nama: ["Nama", sql`t."name"`],
  kota: ["Kota", sql`t."city"`],
});
const partyList = (p: {
  slug: string;
  title: string;
  unit: string;
  range: Extract<Filter, { type: "range" }>;
  table: Prisma.Sql;
  link: string;
  permission: string;
}) =>
  sqlReport({
    slug: p.slug,
    title: p.title,
    description: `Kode, nama, alamat, dan telepon ${p.unit}.`,
    time: "none",
    branch: false,
    unit: p.unit,
    filters: [{ ...p.range, label: "Kode" }, ...partySort.filters],
    columns: [
      col("code", "Kode"),
      col("name", "Nama"),
      col("address", "Alamat"),
      col("city", "Kota"),
      col("province", "Provinsi"),
      col("phone", "Telepon"),
    ],
    note: `Hanya ${p.unit} yang aktif.`,
    order: (ctx) => sql`${partySort.order(ctx)}, t."code"`,
    row: (r, ctx) => ({ href: ctx.can(p.permission) ? `${p.link}/${r.id}/edit` : undefined }),
    query: ({ values: v }) => sql`
      SELECT x."id"::text AS "id", x."code", x."name", x."address", x."city", x."province", x."phone" FROM ${p.table} x
      WHERE x."active" ${between(v, p.range.name, sql`x."code"`)}`,
  });
type Range = Extract<Filter, { type: "range" }>;

export const MASTER_MENUS: ReportMenu[] = [
  {
    title: "Daftar Item",
    kinds: [
      itemList("daftar-item", "Daftar Item Harga Pokok", [CODE, NAME, CATEGORY, RACK, QTY, UNIT, COST]),
      itemList("daftar-item-jual", "Daftar Item Harga Jual", [CODE, NAME, CATEGORY, RACK, QTY, UNIT, PRICE]),
      itemList("daftar-item-tanpa-harga", "Daftar Item Tanpa Harga", [
        CODE,
        NAME,
        CATEGORY,
        RACK,
        QTY,
        UNIT,
        { field: "stock", header: "Konversi", text: (r) => inUnits(r.stock, r.units) },
      ]),
      itemList(
        "daftar-item-gambar",
        "Daftar Item Bergambar",
        [CODE, NAME, CATEGORY, RACK, QTY, UNIT, PRICE, col("note", "Keterangan")],
        { layout: "catalog" },
      ),
      itemList("daftar-item-lengkap", "Daftar Item Lengkap", [
        CODE,
        col("barcode", "Kode Barcode"),
        NAME,
        CATEGORY,
        col("brand", "Merek"),
        QTY,
        UNIT,
        col("cost", "Harga Beli", "money"),
        PRICE,
        col("minStock", "Stok Min", "qty"),
        RACK,
        col("supplier", "Supplier"),
        col("note", "Keterangan"),
      ]),
    ],
  },
  { title: "Daftar Item Multi Harga", kinds: [multiPrice] },
  {
    title: "Daftar Supplier",
    kinds: [
      partyList({
        slug: "daftar-supplier",
        title: "Daftar Supplier",
        unit: "supplier",
        range: supplierRange as Range,
        table: sql`"Supplier"`,
        link: "/supplier",
        permission: "supplier.update",
      }),
    ],
  },
  {
    title: "Daftar Pelanggan",
    kinds: [
      partyList({
        slug: "daftar-pelanggan",
        title: "Daftar Pelanggan",
        unit: "pelanggan",
        range: customerRange as Range,
        table: sql`"Customer"`,
        link: "/pelanggan",
        permission: "pelanggan.update",
      }),
    ],
  },
  {
    title: "Daftar Sales",
    kinds: [
      partyList({
        slug: "daftar-sales",
        title: "Daftar Sales",
        unit: "sales",
        range: salesRange as Range,
        table: sql`"Salesperson"`,
        link: "/sales",
        permission: "sales.update",
      }),
    ],
  },
];
