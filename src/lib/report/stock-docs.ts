// Laporan item masuk, item keluar, dan transfer gudang: satu baris per barang, nilainya dari gerakan stok (angka yang dijurnal).
// Dokumen yang dibatalkan tampil di tanggal aslinya, lalu sebagai baris minus di tanggal batalnya, sama dengan jurnalnya.
import { Prisma, type StockDocType } from "../../generated/prisma/client";
import { branchTable, localText } from "./context";
import { contains, itemFilter, NOTE_VOID, numberFilter, warehouseFilter } from "./documents";
import { categoryFilter } from "./master";
import { sqlReport, type SqlColumn } from "./sql-report";
import type { Filter, ReportCtx, ReportDef, Row } from "./types";

const sql = Prisma.sql;
const none = Prisma.empty;
type Sql = Prisma.Sql;

const PAGES: Partial<Record<StockDocType, { path: string; permission: string }>> = {
  ITEM_IN: { path: "/persediaan/masuk", permission: "itemmasuk.view" },
  ITEM_OUT: { path: "/persediaan/keluar", permission: "itemkeluar.view" },
  POINT_REDEEM: { path: "/poin/tukar", permission: "poin.view" },
  OPNAME: { path: "/persediaan/opname", permission: "opname.view" },
  TRANSFER: { path: "/persediaan/transfer", permission: "transfer.view" },
};
/** Halaman rincian hanya membuka dokumen cabang aktif; transfer juga terlihat oleh cabang tujuannya. */
export const stockRow = (r: Record<string, string | number | null>, ctx: ReportCtx): Partial<Row> => {
  const page = PAGES[r.type as StockDocType];
  const mine = [r.branchId, r.toBranchId].some((id) => Number(id) === ctx.active.id);
  return {
    href: page && mine && ctx.can(page.permission) ? `${page.path}/${r.docId}` : undefined,
    tone: r.sign === "-1" ? "minus" : undefined,
  };
};
export const STOCK_EXTRA = ["docId", "branchId", "toBranchId", "type", "sign"];
export const STOCK_ORDER = sql`t."at", t."docId", t."sign" DESC, t."lineId"`;

/** Berlaku di tanggal dokumen (1) dan dibatalkan di tanggal batal (-1). */
export const EVENTS = sql`CROSS JOIN LATERAL (VALUES (1, d."date"), (-1, d."voidedAt")) AS e("sign", "at")`;
const LINES = sql`JOIN "StockDocumentLine" l ON l."stockDocumentId" = d."id" JOIN "Item" i ON i."id" = l."itemId"
  JOIN "ItemUnit" iu ON iu."id" = l."itemUnitId" JOIN "Unit" u ON u."id" = iu."unitId"`;
/** Nilai barang baris itu saat diposting. Transfer bergerak dua kali (keluar dan masuk), jadi dibaca satu sisi saja. */
const value = (side: Sql) => sql`
  CROSS JOIN LATERAL (SELECT COALESCE(SUM(ABS(m."value")), 0) AS "value" FROM "StockMovement" m
    WHERE m."refType" = d."type"::text AND m."refNo" = d."number" AND m."stockLineId" = l."id" AND ${side}) m`;
export const STOCK_REMARK = sql`CASE WHEN e."sign" = -1 THEN 'Batal: ' || COALESCE(d."voidReason", '-') ELSE d."note" END AS "note"`;
const COLUMNS = sql`l."id" || ':' || e."sign" AS "id", l."id" AS "lineId", d."id" AS "docId", d."branchId", d."type", e."sign", e."at", b."name" AS "branch",
  d."number", ${localText(sql`e."at"`)} AS "day", i."code", i."name" AS "item", u."name" AS "unit", e."sign" * l."qty" AS "qty", e."sign" * m."value" AS "value",
  ROUND(m."value" / NULLIF(l."qty", 0), 2) AS "cost", ${STOCK_REMARK}`;
const where = (v: Record<string, string>) => sql`
  ${contains(v.nomor, sql`d."number"`)} ${contains(v.barang, sql`i."code"`, sql`i."name"`)} ${v.jenis ? sql`AND i."categoryId" = ${Number(v.jenis)}` : none}`;

const ITEM: SqlColumn[] = [
  { field: "code", header: "Kode barang" },
  { field: "item", header: "Nama barang" },
  { field: "qty", header: "Jumlah", kind: "qty" },
  { field: "unit", header: "Satuan" },
];
const VALUE: SqlColumn[] = [
  { field: "cost", header: "Harga pokok (Rp)", kind: "money" },
  { field: "value", header: "Nilai (Rp)", kind: "money", sum: true },
];
const HEAD: SqlColumn[] = [
  { field: "number", header: "Nomor" },
  { field: "day", header: "Tanggal", kind: "date" },
  { field: "branch", header: "Cabang", multi: true },
];
const NOTE: SqlColumn = { field: "note", header: "Keterangan" };

function inOrOut(p: {
  slug: string;
  title: string;
  description: string;
  types: StockDocType[];
  side: Sql; // kolom gudangnya
  note: string;
  kinds?: boolean;
}): ReportDef {
  return sqlReport({
    slug: p.slug,
    title: p.title,
    description: p.description,
    time: "period",
    branch: true,
    filters: [numberFilter, itemFilter, categoryFilter, warehouseFilter, ...(p.kinds ? [outKindFilter] : [])],
    columns: [
      ...HEAD,
      ...(p.kinds ? [{ field: "kind", header: "Jenis" }] : []),
      { field: "warehouse", header: "Gudang" },
      ...ITEM,
      ...VALUE,
      NOTE,
    ],
    note: `${NOTE_VOID} ${p.note}`,
    extra: STOCK_EXTRA,
    order: STOCK_ORDER,
    row: stockRow,
    query: ({ values: v, ...ctx }) => sql`
      SELECT ${COLUMNS}, NULL::int AS "toBranchId", w."name" AS "warehouse", CASE d."type" WHEN 'POINT_REDEEM' THEN 'Tukar poin' ELSE 'Item keluar' END AS "kind"
      FROM ${branchTable(ctx)} JOIN "StockDocument" d ON d."branchId" = b."id" ${EVENTS} JOIN "Warehouse" w ON w."id" = ${p.side} ${LINES} ${value(sql`TRUE`)}
      WHERE d."type" = ANY(${p.types}::"StockDocType"[]) AND d."status" <> 'DRAFT' AND e."at" >= b."from" AND e."at" < b."until"
        ${where(v)} ${v.gudang ? sql`AND w."id" = ${Number(v.gudang)}` : none} ${v.macam ? sql`AND d."type" = ${v.macam}::"StockDocType"` : none}`,
  });
}
const outKindFilter: Filter = {
  type: "select",
  name: "macam",
  label: "Jenis keluar",
  all: "Semua",
  options: [
    { value: "ITEM_OUT", label: "Item keluar" },
    { value: "POINT_REDEEM", label: "Tukar poin" },
  ],
};

const DIRECTIONS = [
  { value: "dalam", label: "Antar gudang satu cabang" },
  { value: "kirim", label: "Dikirim ke cabang lain" },
  { value: "terima", label: "Datang dari cabang lain" },
];
const STATES = [
  { value: "SELESAI", label: "Selesai" },
  { value: "JALAN", label: "Dalam perjalanan" },
  { value: "BATAL", label: "Dibatalkan atau ditolak" },
];

const DIFFERENCES = {
  ada: { label: "Yang berselisih", where: sql`AND x."diff" <> 0` },
  lebih: { label: "Lebih dari catatan", where: sql`AND x."diff" > 0` },
  kurang: { label: "Kurang dari catatan", where: sql`AND x."diff" < 0` },
};
const opname = sqlReport({
  slug: "item-opname",
  title: "Laporan Item Opname",
  description: "Stok menurut catatan, hasil hitungan fisik, selisih, dan nilai selisihnya.",
  time: "period",
  branch: true,
  filters: [
    numberFilter,
    itemFilter,
    categoryFilter,
    warehouseFilter,
    {
      type: "select",
      name: "selisih",
      label: "Selisih",
      all: "Semua barang",
      options: Object.entries(DIFFERENCES).map(([value, d]) => ({ value, label: d.label })),
    },
  ],
  columns: [
    ...HEAD,
    { field: "warehouse", header: "Gudang" },
    { field: "code", header: "Kode barang" },
    { field: "item", header: "Nama barang" },
    { field: "unit", header: "Satuan" },
    { field: "system", header: "Stok catatan", kind: "qty" },
    { field: "real", header: "Stok fisik", kind: "qty" },
    { field: "diff", header: "Selisih", kind: "qty" },
    { field: "value", header: "Nilai selisih (Rp)", kind: "money", sum: true },
    NOTE,
  ],
  note: `${NOTE_VOID} Jumlah dalam satuan dasar. Stok catatan adalah stok saat barang itu dihitung. Nilai selisih sama dengan yang dijurnal: selisih kurang memakai biaya FIFO, selisih lebih memakai harga pokok.`,
  extra: STOCK_EXTRA,
  order: STOCK_ORDER,
  row: stockRow,
  query: ({ values: v, ...ctx }) => sql`
    SELECT * FROM (
      SELECT l."id" || ':' || e."sign" AS "id", l."id" AS "lineId", d."id" AS "docId", d."branchId", NULL::int AS "toBranchId", d."type", e."sign", e."at", b."name" AS "branch",
        d."number", ${localText(sql`e."at"`)} AS "day", w."name" AS "warehouse", i."code", i."name" AS "item",
        (SELECT n."name" FROM "ItemUnit" iu JOIN "Unit" n ON n."id" = iu."unitId" WHERE iu."itemId" = i."id" AND iu."conversion" = 1 ORDER BY iu."id" LIMIT 1) AS "unit",
        l."systemQty" AS "system", l."qty" * l."conversion" AS "real", e."sign" * (l."qty" * l."conversion" - COALESCE(l."systemQty", 0)) AS "diff",
        e."sign" * COALESCE((SELECT SUM(m."value") FROM "StockMovement" m WHERE m."refType" = 'OPNAME' AND m."refNo" = d."number" AND m."stockLineId" = l."id"), 0) AS "value", ${STOCK_REMARK}
      FROM ${branchTable(ctx)} JOIN "StockDocument" d ON d."branchId" = b."id" ${EVENTS}
        JOIN "StockDocumentLine" l ON l."stockDocumentId" = d."id" JOIN "Item" i ON i."id" = l."itemId" LEFT JOIN "Warehouse" w ON w."id" = COALESCE(d."toWarehouseId", d."fromWarehouseId")
      WHERE d."type" = 'OPNAME' AND d."status" <> 'DRAFT' AND e."at" >= b."from" AND e."at" < b."until"
        ${where(v)} ${v.gudang ? sql`AND w."id" = ${Number(v.gudang)}` : none}
    ) x WHERE TRUE ${DIFFERENCES[v.selisih as keyof typeof DIFFERENCES]?.where ?? none}`,
});

export const STOCK_DOC_REPORTS: ReportDef[] = [
  opname,
  inOrOut({
    slug: "item-masuk",
    title: "Laporan Item Masuk",
    description: "Barang masuk di luar pembelian beserta nilainya.",
    types: ["ITEM_IN"],
    side: sql`d."toWarehouseId"`,
    note: "Barang dari pembelian, retur, opname, dan saldo awal tidak termasuk.",
  }),
  inOrOut({
    slug: "item-keluar",
    title: "Laporan Item Keluar",
    description: "Barang keluar di luar penjualan, termasuk barang tukar poin, beserta nilai HPP-nya.",
    types: ["ITEM_OUT", "POINT_REDEEM"],
    side: sql`d."fromWarehouseId"`,
    note: "Nilai memakai biaya FIFO saat barang keluar. Penjualan, retur beli, dan opname tidak termasuk.",
    kinds: true,
  }),
  sqlReport({
    slug: "transfer",
    title: "Laporan Transfer Gudang",
    description: "Barang yang dipindah antar gudang dan antar cabang, beserta status penerimaannya.",
    time: "period",
    branch: true,
    filters: [
      numberFilter,
      itemFilter,
      categoryFilter,
      warehouseFilter,
      { type: "select", name: "arah", label: "Arah", all: "Semua arah", options: DIRECTIONS },
      { type: "select", name: "status", label: "Status", all: "Semua status", options: STATES },
    ],
    columns: [
      HEAD[0],
      HEAD[1],
      { field: "origin", header: "Dari" },
      { field: "target", header: "Ke" },
      ...ITEM,
      { field: "value", header: "Nilai (Rp)", kind: "money", sum: true },
      { field: "state", header: "Status" },
      { field: "received", header: "Diterima", kind: "date" },
      NOTE,
    ],
    note: `${NOTE_VOID} Memuat kiriman dari dan ke cabang yang dipilih, menurut tanggal kirimnya. Status adalah keadaan sekarang. Nilai memakai biaya barang saat dikirim.`,
    extra: STOCK_EXTRA,
    order: STOCK_ORDER,
    row: stockRow,
    query: ({ values: v, ...ctx }) => sql`
      SELECT x.*, CASE x."stateCode" ${Prisma.join(
        STATES.map((s) => sql`WHEN ${s.value} THEN ${s.label}::text`),
        " ",
      )} END AS "state" FROM (
        SELECT ${COLUMNS}, f."branchId" AS "fromBranchId", w."branchId" AS "toBranchId",
          f."name" || CASE WHEN f."branchId" <> w."branchId" THEN ' (' || fb."name" || ')' ELSE '' END AS "origin",
          w."name" || CASE WHEN f."branchId" <> w."branchId" THEN ' (' || wb."name" || ')' ELSE '' END AS "target",
          CASE WHEN d."status" = 'VOID' THEN 'BATAL' WHEN d."receivedAt" IS NULL THEN 'JALAN' ELSE 'SELESAI' END AS "stateCode",
          CASE WHEN d."status" <> 'VOID' THEN ${localText(sql`d."receivedAt"`)} END AS "received"
        FROM "StockDocument" d JOIN "Warehouse" f ON f."id" = d."fromWarehouseId" JOIN "Warehouse" w ON w."id" = d."toWarehouseId"
          JOIN "Branch" fb ON fb."id" = f."branchId" JOIN "Branch" wb ON wb."id" = w."branchId"
          -- satu baris per transfer walau kedua cabangnya dipilih; batas harinya mengikuti cabang pengirim bila ia ikut dipilih
          CROSS JOIN LATERAL (SELECT * FROM ${branchTable(ctx)} WHERE b."id" IN (f."branchId", w."branchId") ORDER BY b."id" = f."branchId" DESC LIMIT 1) b
          ${EVENTS} ${LINES} ${value(sql`m."qty" < 0`)}
        WHERE d."type" = 'TRANSFER' AND d."status" <> 'DRAFT' AND e."at" >= b."from" AND e."at" < b."until" ${where(v)}
          ${v.gudang ? sql`AND ${Number(v.gudang)} IN (f."id", w."id")` : none}
          ${
            v.arah === "dalam"
              ? sql`AND f."branchId" = w."branchId"`
              : v.arah
                ? sql`AND f."branchId" <> w."branchId" AND ${v.arah === "kirim" ? sql`f."branchId"` : sql`w."branchId"`} IN (${Prisma.join(ctx.branches.map((b) => b.id))})`
                : none
          }
      ) x ${v.status ? sql`WHERE x."stateCode" = ${v.status}` : none}`,
  }),
];
