// Menu Laporan > Persediaan di iPOS: item masuk, keluar, opname, transfer, nomor seri, dan mutasi bulanan.
import { Prisma, type StockDocType } from "../../generated/prisma/client";
import { between, branchTable, localText } from "./context";
import { NOTE_VOID, warehouseFilter } from "./documents";
import {
  BASE_UNIT,
  BRANCH,
  brandRange,
  categoryRange,
  col,
  inUnits,
  itemRange,
  numberRange,
  sum,
  supplierRange,
} from "./parts";
import { sqlReport, type Raw, type SqlColumn } from "./sql-report";
import { EVENTS, STOCK_EXTRA, STOCK_ORDER, STOCK_REMARK, stockRow } from "./stock-docs";
import { mutation, serialHistory, serialRow } from "./stock-serials";
import type { Filter, ReportCtx, ReportDef, ReportMenu } from "./types";

const sql = Prisma.sql;
const none = Prisma.empty;

const TITLES: Partial<Record<StockDocType, [slug: string, title: string, description: string]>> = {
  ITEM_IN: ["masuk", "Laporan Item Masuk", "Barang masuk di luar pembelian."],
  ITEM_OUT: ["keluar", "Laporan Item Keluar", "Barang keluar di luar penjualan, termasuk barang tukar poin."],
  TRANSFER: ["transfer-item", "Laporan Transfer Item", "Barang yang dipindah antar gudang."],
};
const targetFilter: Filter = { ...warehouseFilter, name: "tujuan", label: "Gudang Tujuan" } as Filter;
const code = (alias: string) => Prisma.raw(`${alias}."code"`);

function goods(type: "ITEM_IN" | "ITEM_OUT" | "TRANSFER"): ReportDef {
  const [slug, title, description] = TITLES[type]!;
  const transfer = type === "TRANSFER";
  const types = type === "ITEM_OUT" ? ["ITEM_OUT", "POINT_REDEEM"] : [type];
  const warehouse = type === "ITEM_IN" ? sql`d."toWarehouseId"` : sql`d."fromWarehouseId"`;
  return sqlReport({
    slug,
    title,
    description,
    time: "period",
    branch: true,
    filters: [numberRange, warehouseFilter, ...(transfer ? [targetFilter] : [])],
    columns: [
      col("number", "No Transaksi"),
      ...(transfer ? [col("dept", "Dari"), col("target", "Tujuan")] : [col("dept", "Dept.")]),
      col("day", "Tanggal", "date"),
      BRANCH,
      col("code", "Kode Item"),
      col("item", "Nama Item"),
      sum("qty", "Jumlah", "qty"),
      col("unit", "Satuan"),
      col("note", "Keterangan"),
    ],
    note: `${NOTE_VOID}${transfer ? " Memuat kiriman dari gudang cabang yang dipilih, menurut tanggal kirimnya." : ""}`,
    extra: STOCK_EXTRA,
    order: STOCK_ORDER,
    row: stockRow,
    query: ({ values: v, ...ctx }) => sql`
      SELECT l."id" || ':' || e."sign" AS "id", l."id" AS "lineId", d."id" AS "docId", d."branchId", ${transfer ? sql`t."branchId"` : sql`NULL::int`} AS "toBranchId", d."type", e."sign", e."at",
        b."name" AS "branch", d."number", ${localText(sql`e."at"`)} AS "day", w."code" AS "dept", ${transfer ? sql`t."code"` : sql`NULL::text`} AS "target",
        i."code", i."name" AS "item", e."sign" * l."qty" AS "qty", u."name" AS "unit", ${STOCK_REMARK}
      FROM ${branchTable(ctx)} JOIN "StockDocument" d ON d."branchId" = b."id" ${EVENTS} JOIN "Warehouse" w ON w."id" = ${warehouse}
        ${transfer ? sql`JOIN "Warehouse" t ON t."id" = d."toWarehouseId"` : none}
        JOIN "StockDocumentLine" l ON l."stockDocumentId" = d."id" JOIN "Item" i ON i."id" = l."itemId" JOIN "ItemUnit" iu ON iu."id" = l."itemUnitId" JOIN "Unit" u ON u."id" = iu."unitId"
      WHERE d."type" = ANY(${types}::"StockDocType"[]) AND d."status" <> 'DRAFT' AND e."at" >= b."from" AND e."at" < b."until"
        ${between(v, "no", sql`d."number"`)} ${v.gudang ? sql`AND w."id" = ${Number(v.gudang)}` : none} ${transfer && v.tujuan ? sql`AND t."id" = ${Number(v.tujuan)}` : none}`,
  });
}

// ---------- OPNAME ----------

const opnameLines = ({ values: v, ...ctx }: ReportCtx) => sql`
  SELECT x.*, x."real" - x."system" AS "diff" FROM (
    SELECT l."id" || ':' || e."sign" AS "id", l."id" AS "lineId", d."id" AS "docId", d."branchId", NULL::int AS "toBranchId", d."type", e."sign", e."at", b."name" AS "branch",
      ${localText(sql`e."at"`)} AS "day", w."code" AS "dept", ${code("i")}, i."name" AS "item", ${BASE_UNIT} AS "unit",
      e."sign" * COALESCE(l."systemQty", 0) AS "system", e."sign" * l."qty" * l."conversion" AS "real",
      e."sign" * COALESCE((SELECT SUM(m."value") FROM "StockMovement" m WHERE m."refType" = 'OPNAME' AND m."refNo" = d."number" AND m."stockLineId" = l."id"), 0) AS "value"
    FROM ${branchTable(ctx)} JOIN "StockDocument" d ON d."branchId" = b."id" ${EVENTS}
      JOIN "StockDocumentLine" l ON l."stockDocumentId" = d."id" JOIN "Item" i ON i."id" = l."itemId" LEFT JOIN "Warehouse" w ON w."id" = COALESCE(d."toWarehouseId", d."fromWarehouseId")
    WHERE d."type" = 'OPNAME' AND d."status" <> 'DRAFT' AND e."at" >= b."from" AND e."at" < b."until"
      ${between(v, "item", sql`i."code"`)} ${v.gudang ? sql`AND w."id" = ${Number(v.gudang)}` : none}
  ) x`;
const COUNTED: SqlColumn[] = [
  sum("system", "Sebelum", "qty"),
  sum("real", "Fisik", "qty"),
  sum("diff", "Selisih", "qty"),
];
const COST = sum("value", "Harga Pokok");
const NOTE_OPNAME = `${NOTE_VOID} Jumlah dalam satuan dasar. Harga pokok adalah nilai selisihnya, sama dengan yang dijurnal.`;
const opname = (cost: boolean) =>
  sqlReport({
    slug: cost ? "opname-harga-pokok" : "opname",
    kind: cost ? "Item Opname Harga Pokok" : "Item Opname",
    title: `Laporan Item Opname${cost ? " Harga Pokok" : ""}`,
    description: "Stok sebelum opname, hitungan fisik, dan selisihnya.",
    time: "period",
    branch: true,
    unit: "barang",
    filters: [itemRange, warehouseFilter],
    columns: [
      col("dept", "Dept."),
      col("day", "Tanggal", "date"),
      BRANCH,
      col("code", "Kode Item"),
      col("item", "Nama Item"),
      ...COUNTED,
      col("unit", "Satuan"),
      ...(cost ? [COST] : []),
    ],
    note: NOTE_OPNAME,
    extra: STOCK_EXTRA,
    order: STOCK_ORDER,
    row: stockRow,
    query: opnameLines,
  });
const opnameDaily = sqlReport({
  slug: "opname-harian",
  kind: "Item Opname Harian",
  title: "Laporan Item Opname Harian",
  description: "Jumlah hasil opname per hari.",
  time: "period",
  branch: true,
  unit: "hari",
  filters: [itemRange, warehouseFilter],
  columns: [col("day", "Tanggal", "date"), ...COUNTED, COST],
  note: NOTE_OPNAME,
  order: sql`t."day"`,
  query: (ctx) => sql`
    SELECT x."day" AS "id", x."day", SUM(x."system") AS "system", SUM(x."real") AS "real", SUM(x."diff") AS "diff", SUM(x."value") AS "value" FROM (${opnameLines(ctx)}) x GROUP BY x."day"`,
});

// ---------- NOMOR SERI ----------

const serials = sqlReport({
  slug: "item-serial",
  title: "Laporan Item Serial",
  description: "Nomor seri yang ada di stok sekarang, per barang.",
  time: "none",
  branch: true,
  unit: "nomor seri",
  filters: [itemRange, supplierRange, warehouseFilter],
  columns: [
    col("serialNo", "Serial"),
    col("dept", "Dept."),
    BRANCH,
    col("code", "Kode Item"),
    col("item", "Nama Item"),
    col("category", "Jenis"),
    col("rack", "Rak"),
    col("supplierCode", "Kode Supp."),
    col("supplier", "Supplier"),
  ],
  groups: [{ key: "itemId", head: (r) => `Item: ${r.code} ${r.item}`, foot: null }],
  note: "Hanya nomor seri yang masih di stok. Yang sudah keluar ada di Serial History.",
  extra: ["itemId", "serialId", "branchId", "refType"],
  order: sql`t."code", t."itemId", t."serialNo", t."id"`,
  row: serialRow,
  query: ({ values: v, ...ctx }) => sql`
    SELECT s."id"::text AS "id", s."id" AS "serialId", ''::text AS "refType", b."id" AS "branchId", b."name" AS "branch", s."serialNo", w."code" AS "dept", i."id" AS "itemId", i."code", i."name" AS "item",
      c."name" AS "category", i."rack", p."code" AS "supplierCode", p."name" AS "supplier"
    FROM ${branchTable(ctx)} JOIN "Warehouse" w ON w."branchId" = b."id" JOIN "ItemSerial" s ON s."warehouseId" = w."id" AND s."status" = 'IN_STOCK' JOIN "Item" i ON i."id" = s."itemId"
      LEFT JOIN "Category" c ON c."id" = i."categoryId" LEFT JOIN "Supplier" p ON p."id" = i."supplierId"
    WHERE TRUE ${between(v, "item", sql`i."code"`)} ${between(v, "supp", sql`p."code"`)} ${v.gudang ? sql`AND w."id" = ${Number(v.gudang)}` : none}`,
});
const history = sqlReport({
  slug: "serial-history",
  title: "Laporan Serial History",
  description: "Perjalanan tiap nomor seri: masuk, terjual, diretur, dan dipindah.",
  time: "period",
  branch: true,
  filters: [{ type: "range", name: "sn", label: "Serial" }, itemRange],
  columns: [
    col("kind", "Tipe"),
    col("day", "Tanggal", "date"),
    col("serialNo", "Serial"),
    col("code", "Kode Item"),
    col("number", "No Transaksi"),
    BRANCH,
    col("warehouse", "Lokasi"),
    col("party", "Supp./Pel."),
  ],
  note: "Pembatalan tampil sebagai baris tersendiri di tanggal pembatalannya.",
  extra: ["serialId", "branchId", "refType"],
  order: sql`t."at", t."historyId"`,
  row: serialRow,
  query: serialHistory,
});

// ---------- MUTASI ----------

const zeroFilter: Filter = { type: "check", name: "nol", label: "Tampil stok nol" };
const units = (field: string, header: string): SqlColumn => ({
  field,
  header,
  text: (r: Raw) => inUnits(r[field], r.units),
});
const mutasi = (converted: boolean) =>
  sqlReport({
    slug: converted ? "mutasi-konversi" : "mutasi-item",
    kind: converted ? "Mutasi Item Konversi" : "Mutasi Item",
    title: `Laporan Mutasi Item${converted ? " Konversi" : ""}`,
    description: "Stok awal, masuk, keluar, dan akhir tiap barang di setiap gudang untuk satu bulan.",
    time: "month",
    branch: true,
    unit: "baris",
    filters: [warehouseFilter, itemRange, categoryRange, brandRange, supplierRange, zeroFilter],
    columns: [
      col("code", "Kode Item"),
      col("item", "Nama Item"),
      BRANCH,
      col("dept", "Dept."),
      ...(converted
        ? [units("openQty", "Awal"), units("inQty", "Masuk"), units("outQty", "Keluar"), units("endQty", "Akhir")]
        : [
            col("unit", "Satuan"),
            col("openQty", "Awal", "qty"),
            sum("openValue", "Nilai Awal"),
            col("inQty", "Masuk", "qty"),
            sum("inValue", "Nilai Masuk"),
            col("outQty", "Keluar", "qty"),
            sum("outValue", "Nilai Keluar"),
            col("endQty", "Akhir", "qty"),
          ]),
      sum("endValue", converted ? "Nilai" : "Nilai Akhir"),
    ],
    note: "Tanpa centang Tampil stok nol, barang yang stok akhir dan nilainya nol disembunyikan. Transfer dan pembatalan terhitung masuk dan keluar. Baris Penyesuaian HPP timbul saat stok minus ditutup barang masuk; tidak tampil bila laporan disaring.",
    extra: ["branchId", "units"],
    order: sql`t."ord", t."code", t."itemId", t."branchId", t."dept", t."id"`,
    row: (r, ctx) => ({
      href:
        r.code !== null && Number(r.branchId) === ctx.active.id && ctx.can("item.view")
          ? `/kartu-stok?${new URLSearchParams({ item: String(r.code), from: ctx.from, to: ctx.to })}`
          : undefined,
    }),
    query: (ctx) => sql`
      SELECT q.* FROM (${mutation(ctx, true)}) q ${ctx.values.nol ? none : sql`WHERE q."ord" = 2 OR q."endQty" <> 0 OR q."endValue" <> 0`}`,
  });

export const STOCK_MENUS: ReportMenu[] = [
  ...(["ITEM_IN", "ITEM_OUT"] as const).map((t): ReportMenu => ({ title: TITLES[t]![1], kinds: [goods(t)] })),
  { title: "Laporan Item Opname", kinds: [opname(false), opname(true), opnameDaily] },
  { title: "Laporan Transfer Item", kinds: [goods("TRANSFER")] },
  { title: "Laporan Item Serial", kinds: [serials] },
  { title: "Laporan Serial History", kinds: [history] },
  { title: "Laporan Mutasi Item", kinds: [mutasi(false), mutasi(true)] },
];
