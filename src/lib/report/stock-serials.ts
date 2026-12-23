// Laporan nomor seri, riwayatnya, dan mutasi stok. Nomor seri dibaca dari SerialHistory: keadaan pada suatu tanggal adalah baris
// terakhir sampai hari itu, jadi jumlah yang "di stok" sama dengan jumlah stoknya di tanggal yang sama.
import { Prisma } from "../../generated/prisma/client";
import { SERIAL_STATUS } from "../stock/serial";
import { refLabel } from "../stock/stock-card";
import { at, between, branchTable, localText } from "./context";
import { contains, itemFilter, numberFilter, warehouseFilter } from "./documents";
import { categoryFilter } from "./master";
import { UNITS } from "./parts";
import { sqlReport, type SqlColumn } from "./sql-report";
import type { Filter, ReportCtx, ReportDef, Row } from "./types";

const sql = Prisma.sql;
const none = Prisma.empty;
type Sql = Prisma.Sql;

const STATES = { ...SERIAL_STATUS, TRANSIT: "Dalam perjalanan" };
const REF_TYPES = [
  "OPENING",
  "PURCHASE",
  "PURCHASE_RETURN",
  "SALE",
  "POS_SALE",
  "SALES_RETURN",
  "ITEM_IN",
  "ITEM_OUT",
  "OPNAME",
  "POINT_REDEEM",
  "TRANSFER",
  "TRANSFER_TERIMA",
].flatMap((t) => [t, `${t}_VOID`]);
const labels = (column: Sql, pairs: [string, string][]) =>
  sql`CASE ${column} ${Prisma.join(
    pairs.map(([k, v]) => sql`WHEN ${k} THEN ${v}::text`),
    " ",
  )} END`;
const action = (column: Sql) =>
  labels(
    column,
    REF_TYPES.map((t) => [t, refLabel(t)]),
  );
const state = (column: Sql) => labels(column, Object.entries(STATES));

const serialFilter: Filter = { type: "text", name: "seri", label: "Nomor seri" };
const stateFilter = (label: string): Filter => ({
  type: "select",
  name: "keadaan",
  label,
  all: "Semua keadaan",
  options: Object.entries(STATES).map(([value, l]) => ({ value, label: l })),
});
/** Rentang jenis, merek, atau supplier barang. */
const byMaster = (v: Record<string, string>, name: string, table: string, id: Sql, column: Sql) =>
  v[`${name}1`] || v[`${name}2`]
    ? sql`AND EXISTS (SELECT 1 FROM ${Prisma.raw(`"${table}"`)} q WHERE q."id" = ${id} ${between(v, name, column)})`
    : none;
const itemWhere = (v: Record<string, string>) => sql`
  ${contains(v.barang, sql`i."code"`, sql`i."name"`)} ${v.jenis ? sql`AND i."categoryId" = ${Number(v.jenis)}` : none} ${between(v, "item", sql`i."code"`)}
  ${byMaster(v, "jns", "Category", sql`i."categoryId"`, sql`q."name"`)} ${byMaster(v, "mrk", "Brand", sql`i."brandId"`, sql`q."name"`)}
  ${byMaster(v, "supp", "Supplier", sql`i."supplierId"`, sql`q."code"`)}`;

/** Pelanggan atau supplier dokumen yang nomornya h."refNo". */
const PARTY = sql`
  LEFT JOIN "Document" d ON d."number" = h."refNo" LEFT JOIN "StockDocument" sd ON sd."number" = h."refNo"
  LEFT JOIN "Customer" pc ON pc."id" = COALESCE(d."customerId", sd."customerId") LEFT JOIN "Supplier" ps ON ps."id" = d."supplierId"`;
const PARTY_NAME = sql`COALESCE(pc."name", ps."name")`;

const ITEM: SqlColumn[] = [
  { field: "code", header: "Kode barang" },
  { field: "item", header: "Nama barang" },
];
const BRANCH: SqlColumn = { field: "branch", header: "Cabang", multi: true };
/** Halaman riwayat nomor seri hanya membuka serial yang pernah berada di gudang cabang aktif. */
export const serialRow = (r: Record<string, string | number | null>, ctx: ReportCtx): Partial<Row> => ({
  href: Number(r.branchId) === ctx.active.id && ctx.can("serial.view") ? `/persediaan/serial/${r.serialId}` : undefined,
  tone: String(r.refType).endsWith("_VOID") ? "minus" : undefined,
});

/**
 * Perubahan nilai persediaan karena penutupan stok minus, per dokumen: jurnal "_SELISIH" di akun persediaan (Setting Perkiraan atau
 * akun khusus barang). Barang yang dulu dijual minus lalu kembali sudah dicatat dengan biaya nyata di gerakan stoknya, jadi selisih
 * itu dikurangkan supaya tidak terhitung dua kali.
 */
const ADJUSTMENTS = sql`
  SELECT x."branchId", x."at", SUM(x."value") AS "value" FROM (
    SELECT j."branchId", j."date" AS "at", j."refNo", jl."debit" - jl."credit" AS "value"
    FROM "Journal" j JOIN "JournalLine" jl ON jl."journalId" = j."id"
    WHERE right(j."refType", 8) = '_SELISIH' AND (
      jl."accountId" IN (SELECT m."accountId" FROM "AccountMapping" m WHERE m."branchId" = j."branchId" AND m."key" = 'ITEM_PERS')
      OR jl."accountId" IN (SELECT i."inventoryAccountId" FROM "Item" i WHERE i."inventoryAccountId" IS NOT NULL))
    UNION ALL
    SELECT w."branchId", m."date", m."refNo", ROUND(m."qty" * src."unitCost", 2) - m."value"
    FROM "StockLayerUsage" src JOIN "StockLayerUsage" u ON u."sourceUsageId" = src."id" AND u."layerId" IS NOT NULL
      JOIN "StockMovement" m ON m."id" = u."movementId" JOIN "Warehouse" w ON w."id" = m."warehouseId"
    WHERE src."layerId" IS NULL
  ) x GROUP BY x."branchId", x."at", x."refNo"`;

/**
 * Saldo awal, masuk, keluar per barang per cabang. Semua gudang cabang ikut, termasuk barang yang masih dalam perjalanan.
 * Jurnal penyesuaian HPP (penutupan stok minus) tidak punya gerakan stok dan tidak menyebut barangnya, jadi tampil sebagai
 * satu baris tersendiri per cabang supaya jumlah nilai akhirnya sama dengan akun persediaan. Disaring = baris itu tidak ikut.
 * byWarehouse = satu baris per barang per gudang, dengan kode gudangnya di "dept".
 */
export function mutation(ctx: ReportCtx, byWarehouse = false): Sql {
  const { values: v } = ctx;
  const whole =
    !v.barang &&
    !v.jenis &&
    !v.gudang &&
    !/\S/.test(["item", "jns", "mrk", "supp"].map((n) => (v[`${n}1`] ?? "") + (v[`${n}2`] ?? "")).join(""));
  const dept = byWarehouse ? sql`w."code"` : sql`NULL::text`;
  const key = byWarehouse ? sql`w."id"` : sql`0`;
  const amounts = (now: Sql, value: Sql, incoming: Sql) => sql`
    COALESCE(SUM(${value}) FILTER (WHERE NOT ${now}), 0) AS "openValue",
    COALESCE(SUM(${value}) FILTER (WHERE ${now} AND ${incoming}), 0) AS "inValue",
    COALESCE(SUM(-${value}) FILTER (WHERE ${now} AND NOT ${incoming}), 0) AS "outValue", COALESCE(SUM(${value}), 0) AS "endValue"`;
  const moved = sql`(m."date" >= b."from")`;
  return sql`
    SELECT x."itemId" || ':' || x."branchId" ${byWarehouse ? sql`|| ':' || x."deptId"` : none} AS "id", 1 AS "ord", x.*, i."code", i."name" AS "item",
      (SELECT u."name" FROM "ItemUnit" iu JOIN "Unit" u ON u."id" = iu."unitId" WHERE iu."itemId" = i."id" AND iu."conversion" = 1 ORDER BY iu."id" LIMIT 1) AS "unit", ${UNITS} AS "units"
    FROM (
      SELECT m."itemId", b."id" AS "branchId", b."name" AS "branch", ${dept} AS "dept", ${key} AS "deptId",
        COALESCE(SUM(m."qty") FILTER (WHERE NOT ${moved}), 0) AS "openQty",
        COALESCE(SUM(m."qty") FILTER (WHERE ${moved} AND m."qty" >= 0), 0) AS "inQty",
        COALESCE(SUM(-m."qty") FILTER (WHERE ${moved} AND m."qty" < 0), 0) AS "outQty",
        SUM(m."qty") AS "endQty", COUNT(*) FILTER (WHERE ${moved}) AS "moves", ${amounts(moved, sql`m."value"`, sql`m."qty" >= 0`)}
      FROM ${branchTable(ctx)} JOIN "Warehouse" w ON w."branchId" = b."id" JOIN "StockMovement" m ON m."warehouseId" = w."id"
      WHERE m."date" < b."until" ${v.gudang ? sql`AND w."id" = ${Number(v.gudang)}` : none}
      GROUP BY m."itemId", b."id", b."name", 4, 5
    ) x JOIN "Item" i ON i."id" = x."itemId"
    WHERE (x."moves" > 0 OR x."openQty" <> 0 OR x."openValue" <> 0) ${itemWhere(v)}
    ${
      whole
        ? sql`UNION ALL
    SELECT 'HPP:' || y."branchId", 2, NULL, y."branchId", y."branch", NULL, 0, NULL, NULL, NULL, NULL, NULL, y."openValue", y."inValue", y."outValue", y."endValue",
      NULL, 'Penyesuaian HPP stok minus', NULL, NULL
    FROM (
      SELECT b."id" AS "branchId", b."name" AS "branch", ${amounts(sql`(a."at" >= b."from")`, sql`a."value"`, sql`a."value" >= 0`)}
      FROM ${branchTable(ctx)} JOIN (${ADJUSTMENTS}) a ON a."branchId" = b."id" AND a."at" < b."until" GROUP BY b."id", b."name"
    ) y WHERE y."openValue" <> 0 OR y."inValue" <> 0 OR y."outValue" <> 0`
        : none
    }`;
}

/** Setiap perpindahan nomor seri di cabang dan periode laporan. */
export const serialHistory = ({ values: v, ...ctx }: ReportCtx) => sql`
      SELECT x.*, ${state(sql`x."stateCode"`)} AS "state" FROM (
        SELECT h."id"::text AS "id", h."id" AS "historyId", h."date" AS "at", h."refType", s."id" AS "serialId", b."id" AS "branchId", b."name" AS "branch",
          s."serialNo", ${localText(sql`h."date"`, true)} AS "day", i."code", i."name" AS "item", ${action(sql`h."refType"`)} AS "kind", h."refNo" AS "number",
          ${PARTY_NAME} AS "party", CASE WHEN hw."isTransit" THEN 'TRANSIT' ELSE h."status"::text END AS "stateCode",
          COALESCE(hw."name", b."warehouse") || CASE WHEN hw."branchId" <> b."id" THEN ' (' || hb."name" || ')' ELSE '' END AS "warehouse"
        FROM "SerialHistory" h JOIN "ItemSerial" s ON s."id" = h."serialId" JOIN "Item" i ON i."id" = s."itemId"
          LEFT JOIN "Warehouse" hw ON hw."id" = h."warehouseId" LEFT JOIN "Branch" hb ON hb."id" = hw."branchId"
          -- cabang pemilik gerakan itu; penerimaan antar cabang menyentuh dua cabang dan dihitung sekali, di penerima bila ia dipilih
          CROSS JOIN LATERAL (
            SELECT b.*, w."name" AS "warehouse" FROM "StockMovement" m JOIN "Warehouse" w ON w."id" = m."warehouseId" JOIN ${branchTable(ctx)} ON b."id" = w."branchId"
            WHERE m."refType" = h."refType" AND m."refNo" = h."refNo" AND m."itemId" = s."itemId" ORDER BY w."id" IS NOT DISTINCT FROM h."warehouseId" DESC, m."id" LIMIT 1
          ) b ${PARTY}
        WHERE h."date" >= ${at(first(ctx))} AND h."date" < ${at(last(ctx))} AND h."date" >= b."from" AND h."date" < b."until"
          ${contains(v.seri, sql`s."serialNo"`)} ${between(v, "sn", sql`s."serialNo"`)} ${contains(v.nomor, sql`h."refNo"`)} ${itemWhere(v)}
          ${
            v.gudang
              ? sql`AND EXISTS (SELECT 1 FROM "StockMovement" m WHERE m."refType" = h."refType" AND m."refNo" = h."refNo" AND m."itemId" = s."itemId" AND m."warehouseId" = ${Number(v.gudang)})`
              : none
          }
      ) x ${v.keadaan ? sql`WHERE x."stateCode" = ${v.keadaan}` : none}`;

export const SERIAL_REPORTS: ReportDef[] = [
  sqlReport({
    slug: "mutasi-stok",
    title: "Laporan Mutasi Stok",
    description: "Stok awal, masuk, keluar, dan akhir tiap barang beserta nilainya untuk satu periode.",
    time: "period",
    branch: true,
    unit: "baris",
    filters: [itemFilter, categoryFilter, warehouseFilter],
    columns: [
      ...ITEM,
      BRANCH,
      { field: "unit", header: "Satuan" },
      { field: "openQty", header: "Awal", kind: "qty" },
      { field: "inQty", header: "Masuk", kind: "qty" },
      { field: "outQty", header: "Keluar", kind: "qty" },
      { field: "endQty", header: "Akhir", kind: "qty" },
      { field: "openValue", header: "Nilai awal (Rp)", kind: "money", sum: true },
      { field: "inValue", header: "Nilai masuk (Rp)", kind: "money", sum: true },
      { field: "outValue", header: "Nilai keluar (Rp)", kind: "money", sum: true },
      { field: "endValue", header: "Nilai akhir (Rp)", kind: "money", sum: true },
    ],
    note: "Jumlah dalam satuan dasar. Transfer dan pembatalan terhitung sebagai masuk dan keluar, sama seperti di kartu stok; barang dalam perjalanan masih milik cabang pengirim. Penyesuaian HPP timbul saat stok minus ditutup barang masuk dengan harga berbeda, atau saat transaksi bertanggal mundur mengubah HPP penjualan sesudahnya; baris ini tidak tampil bila laporan disaring. Nilai akhir sama dengan akun persediaan, kecuali beda beberapa sen karena pembulatan.",
    extra: ["branchId"],
    order: sql`t."ord", t."item", t."itemId", t."branchId"`,
    row: (r, ctx) => ({
      href:
        r.code !== null && Number(r.branchId) === ctx.active.id && ctx.can("item.view")
          ? `/kartu-stok?${new URLSearchParams({ item: String(r.code), from: ctx.from, to: ctx.to, ...(ctx.values.gudang && { wh: ctx.values.gudang }) })}`
          : undefined,
    }),
    query: mutation,
  }),
  sqlReport({
    slug: "serial",
    title: "Laporan Nomor Seri",
    description: "Keadaan dan gudang terakhir tiap nomor seri pada satu tanggal.",
    time: "date",
    branch: true,
    unit: "nomor seri",
    filters: [serialFilter, itemFilter, categoryFilter, warehouseFilter, stateFilter("Keadaan")],
    columns: [
      { field: "serialNo", header: "Nomor seri" },
      ...ITEM,
      { field: "state", header: "Keadaan" },
      BRANCH,
      { field: "warehouse", header: "Gudang terakhir" },
      { field: "day", header: "Sejak", kind: "date" },
      { field: "kind", header: "Transaksi terakhir" },
      { field: "number", header: "Nomor transaksi" },
      { field: "party", header: "Pelanggan / supplier" },
    ],
    note: "Nomor seri tercatat di cabang yang terakhir menyimpannya, termasuk yang sudah terjual dari sana.",
    extra: ["serialId", "branchId"],
    order: sql`t."item", t."code", t."serialNo", t."id"`,
    row: (r, ctx) => ({ ...serialRow(r, ctx), tone: undefined }),
    query: ({ values: v, ...ctx }) => sql`
      SELECT x.*, ${state(sql`x."stateCode"`)} AS "state" FROM (
        SELECT s."id" || ':' || b."id" AS "id", s."id" AS "serialId", b."id" AS "branchId", b."name" AS "branch", s."serialNo", i."code", i."name" AS "item",
          CASE WHEN h."status" = 'IN_STOCK' AND w."isTransit" THEN 'TRANSIT' ELSE h."status"::text END AS "stateCode", w."name" AS "warehouse",
          ${localText(sql`h."date"`)} AS "day", ${action(sql`h."refType"`)} AS "kind", h."refNo" AS "number", ${PARTY_NAME} AS "party"
        FROM ${branchTable(ctx)} JOIN "ItemSerial" s
            ON EXISTS (SELECT 1 FROM "SerialHistory" y JOIN "Warehouse" yw ON yw."id" = y."warehouseId" WHERE y."serialId" = s."id" AND yw."branchId" = b."id")
          JOIN "Item" i ON i."id" = s."itemId"
          CROSS JOIN LATERAL (SELECT * FROM "SerialHistory" y WHERE y."serialId" = s."id" AND y."date" < b."until" ORDER BY y."id" DESC LIMIT 1) h
          CROSS JOIN LATERAL (SELECT yw.* FROM "SerialHistory" y JOIN "Warehouse" yw ON yw."id" = y."warehouseId"
            WHERE y."serialId" = s."id" AND y."date" < b."until" ORDER BY y."id" DESC LIMIT 1) w
          ${PARTY}
        WHERE w."branchId" = b."id" ${contains(v.seri, sql`s."serialNo"`)} ${itemWhere(v)} ${v.gudang ? sql`AND w."id" = ${Number(v.gudang)}` : none}
      ) x ${v.keadaan ? sql`WHERE x."stateCode" = ${v.keadaan}` : none}`,
  }),
  sqlReport({
    slug: "serial-riwayat",
    title: "Laporan History Nomor Seri",
    description: "Setiap perpindahan nomor seri: masuk, terjual, diretur, dipindah, dan dibatalkan.",
    time: "period",
    branch: true,
    filters: [
      serialFilter,
      itemFilter,
      numberFilter,
      categoryFilter,
      warehouseFilter,
      stateFilter("Keadaan sesudahnya"),
    ],
    columns: [
      { field: "serialNo", header: "Nomor seri" },
      { field: "day", header: "Waktu", kind: "date" },
      ...ITEM,
      { field: "kind", header: "Transaksi" },
      { field: "number", header: "Nomor transaksi" },
      { field: "party", header: "Pelanggan / supplier" },
      { field: "state", header: "Keadaan sesudahnya" },
      BRANCH,
      { field: "warehouse", header: "Gudang" },
    ],
    note: "Pembatalan tampil sebagai baris tersendiri di tanggal pembatalannya. Penerimaan transfer antar cabang terlihat di kedua cabang.",
    extra: ["serialId", "branchId", "refType"],
    order: sql`t."at", t."historyId"`,
    row: serialRow,
    query: serialHistory,
  }),
];
/** Batas terluar semua cabang, supaya indeks tanggal terpakai sebelum batas hari tiap cabang diperiksa. */
const first = (ctx: Pick<ReportCtx, "branches">) => new Date(Math.min(...ctx.branches.map((b) => b.from.getTime())));
const last = (ctx: Pick<ReportCtx, "branches">) => new Date(Math.max(...ctx.branches.map((b) => b.until.getTime())));
