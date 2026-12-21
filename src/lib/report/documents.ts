// Laporan pesanan, faktur, dan retur, dipakai pembelian dan penjualan.
// Dokumen yang dibatalkan tetap ada di tanggal aslinya, lalu muncul lagi sebagai baris minus di tanggal pembatalannya.
// Itu sama dengan jurnalnya (jurnal pembalik bertanggal pembatalan), jadi laporan periode apa pun cocok dengan buku besar.
import { Prisma, type DocType } from "../../generated/prisma/client";
import { branchTable, likeText, localText } from "./context";
import { categoryFilter } from "./master";
import { sqlReport, type SqlColumn } from "./sql-report";
import type { Filter, ReportCtx, ReportDef, Row } from "./types";

const sql = Prisma.sql;
const none = Prisma.empty;
type Sql = Prisma.Sql;

/**
 * Kejadian dokumen di periode laporan: "docId", "sign" (1 berlaku, -1 dibatalkan), "at", "tz", "branch".
 * Dua SELECT terpisah supaya masing-masing memakai index tanggalnya. Draf tidak pernah ikut.
 */
export function docEvents(ctx: ReportCtx, types: DocType[]): Sql {
  const one = (sign: number, column: Sql) => sql`
    SELECT d."id" AS "docId", ${sign}::int AS "sign", ${column} AS "at", b."tz", b."name" AS "branch"
    FROM ${branchTable(ctx)} JOIN "Document" d ON d."branchId" = b."id"
    WHERE d."type" = ANY(${types}::"DocType"[]) AND d."status" <> 'DRAFT' AND ${column} >= b."from" AND ${column} < b."until"`;
  return sql`(${one(1, sql`d."date"`)} UNION ALL ${one(-1, sql`d."voidedAt"`)})`;
}

export type Side = {
  party: string; // "Supplier" | "Pelanggan"
  partySql: { table: Sql; id: Sql };
  order: DocType;
  invoices: DocType[];
  back: DocType;
  forward: "IN" | "OUT"; // arah uang saat faktur dibayar
  moved: string; // "diterima" | "dikirim"
  debt: string; // "Hutang" | "Piutang"
  /** Halaman rincian dokumen dan hak melihatnya. */
  pages: Partial<Record<DocType, { path: string; permission: string }>>;
};

/** Tautan ke rincian hanya untuk dokumen cabang yang sedang aktif, karena halaman rincian dibatasi cabang aktif. */
export function docRow(side: Side) {
  return (r: Record<string, string | number | null>, ctx: ReportCtx): Partial<Row> => {
    const page = side.pages[r.type as DocType];
    return {
      href:
        page && Number(r.branchId) === ctx.active.id && ctx.can(page.permission)
          ? `${page.path}/${r.docId}`
          : undefined,
      tone: r.sign === "-1" ? "minus" : undefined,
    };
  };
}
export const EXTRA = ["docId", "branchId", "type", "sign"];
export const NOTE_VOID =
  "Dokumen yang dibatalkan tetap tampil di tanggal aslinya, lalu dikurangkan di tanggal pembatalannya (baris minus).";

export const warehouseFilter: Filter = {
  type: "select",
  name: "gudang",
  label: "Gudang",
  all: "Semua gudang",
  options: async (db, branches) =>
    (
      await db.warehouse.findMany({
        where: { branchId: { in: branches.map((b) => b.id) }, isTransit: false },
        select: { id: true, name: true },
        orderBy: [{ branchId: "asc" }, { id: "asc" }],
      })
    ).map((w) => ({ value: String(w.id), label: w.name })),
};
export const numberFilter: Filter = { type: "text", name: "nomor", label: "Nomor" };
export const itemFilter: Filter = {
  type: "text",
  name: "barang",
  label: "Barang",
  placeholder: "Kode atau nama barang",
};
export const partyFilter = (side: Side): Filter => ({
  type: "text",
  name: "pihak",
  label: side.party,
  placeholder: `Kode atau nama ${side.party.toLowerCase()}`,
});

export const contains = (v: string, ...columns: Sql[]) =>
  v
    ? sql`AND (${Prisma.join(
        columns.map((c) => sql`${c} ILIKE ${likeText(v)}`),
        " OR ",
      )})`
    : none;
export const NONE = "tanpa";
/** Wilayah pelanggan (p); wilayah induk mencakup semua sub wilayahnya. */
export const regionWhere = (v: string | undefined) =>
  v === NONE
    ? sql`AND p."regionId" IS NULL`
    : v
      ? sql`AND p."regionId" IN (SELECT r."id" FROM "Region" r WHERE r."id" = ${Number(v)} OR r."parentId" = ${Number(v)})`
      : none;
const docWhere = (v: Record<string, string>) => sql`
  ${contains(v.nomor, sql`d."number"`)} ${contains(v.pihak, sql`p."code"`, sql`p."name"`)}
  ${v.gudang ? sql`AND d."warehouseId" = ${Number(v.gudang)}` : none}
  ${v.macam ? sql`AND d."type" = ${v.macam}::"DocType"` : none}
  ${regionWhere(v.wilayah)}
  ${v.pembuat ? sql`AND d."userId" = ${Number(v.pembuat)}` : none}
  ${v.sales ? sql`AND EXISTS (SELECT 1 FROM "DocumentSales" ds WHERE ds."documentId" = d."id" AND ds."salespersonId" = ${Number(v.sales)})` : none}`;
const itemWhere = (v: Record<string, string>) => sql`
  ${contains(v.barang, sql`i."code"`, sql`i."name"`)} ${v.jenis ? sql`AND i."categoryId" = ${Number(v.jenis)}` : none}`;
const partyJoin = (side: Side) => sql`LEFT JOIN ${side.partySql.table} p ON p."id" = ${side.partySql.id}`;

/** Nilai barang setelah semua diskon, tanpa pajak, biaya lain, dan pembulatan; sama dengan jumlah netTotal barisnya. */
// biaya lain yang dibayar terpisah (pembelian, ikut iPOS) tidak ada di total
export const OTHER_IN_TOTAL = sql`CASE WHEN d."otherCostSeparate" THEN 0 ELSE d."otherCost" END`;
export const NET = sql`(d."total" - d."tax" - ${OTHER_IN_TOTAL} - d."rounding")`;
/** Uang yang ikut jurnal dokumen ini (bernomor "<nomor dokumen>-n"), bukan pelunasan sesudahnya. */
export const docMoney = (direction: "IN" | "OUT", method: Sql = sql`y."method" <> 'POINT'`) => sql`
  COALESCE((SELECT SUM(a."amount") FROM "PaymentAllocation" a JOIN "Payment" y ON y."id" = a."paymentId"
    WHERE a."documentId" = d."id" AND y."direction" = ${direction}::"PayDirection" AND starts_with(y."number", d."number" || '-') AND ${method}), 0)`;
export const DEPOSIT = sql`COALESCE((SELECT SUM(u."amount") FROM "DepositUsage" u WHERE u."invoiceDocumentId" = d."id"), 0)`;
export const REMARK = sql`CASE WHEN e."sign" = -1 THEN 'Batal: ' || COALESCE(d."voidReason", '-') ELSE d."note" END AS "note"`;

const col = (field: string, header: string, kind?: SqlColumn["kind"], sum = false): SqlColumn => ({
  field,
  header,
  kind,
  sum,
});
const BRANCH: SqlColumn = { field: "branch", header: "Cabang", multi: true };
const money = (field: string, header: string) => col(field, `${header} (Rp)`, "money", true);
/** Nota kasir ditampilkan dengan jamnya; dokumen lain hanya tanggal, karena tanggalnya dipilih pengguna. */
export const dayOf = (time?: boolean) => {
  const text = (t: boolean) => localText(sql`e."at"`, t, sql`e."tz"`);
  return time ? sql`CASE d."type" WHEN 'POS_SALE' THEN ${text(true)} ELSE ${text(false)} END` : text(false);
};
const EVENT_ORDER = sql`t."at", t."docId", t."sign" DESC`;

// ---------- FAKTUR ----------

type Texts = { slug: string; title: string; description: string };

export function invoiceReport(
  side: Side,
  t: Texts,
  more: { points?: boolean; filters?: Filter[]; time?: boolean } = {},
) {
  const paid = docMoney(side.forward);
  const points = more.points ? docMoney(side.forward, sql`y."method" = 'POINT'`) : sql`0::numeric`;
  return sqlReport({
    ...t,
    time: "period",
    branch: true,
    unit: "baris",
    filters: [numberFilter, partyFilter(side), warehouseFilter, ...(more.filters ?? [])],
    columns: [
      col("number", "Nomor"),
      col("day", "Tanggal", "date"),
      BRANCH,
      ...(more.points ? [col("kind", "Jenis")] : []),
      col("party", side.party),
      money("cut", "Potongan nota"),
      money("net", "Nilai barang"),
      money("tax", "Pajak"),
      money("other", "Biaya lain"),
      ...(side.forward === "IN" ? [money("round", "Pembulatan")] : [money("separate", "Biaya dibayar terpisah")]),
      money("total", "Total"),
      money("paid", "Dibayar"),
      ...(more.points ? [money("points", "Poin")] : []),
      money("deposit", "DP"),
      money("debt", side.debt),
      col("note", "Keterangan"),
    ],
    note: `${NOTE_VOID} Nilai barang sudah dikurangi semua diskon. Dibayar dan ${side.debt} adalah keadaan saat faktur diposting; pelunasan sesudahnya ada di laporan ${side.debt}.${side.forward === "OUT" ? " Biaya dibayar terpisah tidak masuk total dan hutang." : ""}`,
    extra: EXTRA,
    order: EVENT_ORDER,
    row: docRow(side),
    query: ({ values, ...ctx }) => sql`
      SELECT x.*, x."total" - x."paid" - x."points" - x."deposit" AS "debt" FROM (
        SELECT d."id" || ':' || e."sign" AS "id", d."id" AS "docId", d."branchId", d."type", e."sign", e."at", e."branch",
          d."number", ${dayOf(more.time)} AS "day", COALESCE(p."name", 'Umum') AS "party",
          CASE d."type" WHEN 'POS_SALE' THEN 'Kasir' ELSE 'Faktur' END AS "kind",
          e."sign" * (d."subtotal" - ${NET} - CASE WHEN d."taxMode" = 'INCLUDE' THEN d."tax" ELSE 0 END) AS "cut",
          e."sign" * ${NET} AS "net", e."sign" * d."tax" AS "tax", e."sign" * ${OTHER_IN_TOTAL} AS "other", e."sign" * d."rounding" AS "round",
          e."sign" * (d."otherCost" - ${OTHER_IN_TOTAL}) AS "separate", e."sign" * d."total" AS "total",
          e."sign" * ${paid} AS "paid", e."sign" * ${points} AS "points", e."sign" * ${DEPOSIT} AS "deposit", ${REMARK}
        FROM ${docEvents({ ...ctx, values }, side.invoices)} e JOIN "Document" d ON d."id" = e."docId" ${partyJoin(side)}
        WHERE TRUE ${docWhere(values)}
      ) x`,
  });
}

// ---------- RETUR ----------

export function returnReport(side: Side, t: Texts, more: { points?: boolean; filters?: Filter[] } = {}) {
  const back = side.forward === "IN" ? "OUT" : "IN";
  return sqlReport({
    ...t,
    time: "period",
    branch: true,
    filters: [numberFilter, partyFilter(side), warehouseFilter, ...(more.filters ?? [])],
    columns: [
      col("number", "Nomor"),
      col("day", "Tanggal", "date"),
      BRANCH,
      col("party", side.party),
      col("source", "Dari"),
      money("net", "Nilai barang"),
      money("tax", "Pajak"),
      ...(side.forward === "OUT" ? [money("other", "Biaya lain"), money("separate", "Biaya dibayar terpisah")] : []),
      money("total", "Total"),
      money("offset", `Potong ${side.debt.toLowerCase()}`),
      money("refund", "Uang kembali"),
      ...(more.points ? [money("points", "Kembali poin")] : []),
      col("note", "Keterangan"),
    ],
    note: `${NOTE_VOID} Biaya lain di faktur tidak ikut dikembalikan.${side.forward === "OUT" ? " Biaya lain hanya ada di retur tanpa faktur; biaya dibayar terpisah tidak masuk total." : ""}`,
    extra: EXTRA,
    order: EVENT_ORDER,
    row: docRow(side),
    query: ({ values, ...ctx }) => sql`
      SELECT d."id" || ':' || e."sign" AS "id", d."id" AS "docId", d."branchId", d."type", e."sign", e."at", e."branch",
        d."number", ${localText(sql`e."at"`, false, sql`e."tz"`)} AS "day", COALESCE(p."name", 'Umum') AS "party", s."number" AS "source",
        e."sign" * ${NET} AS "net", e."sign" * d."tax" AS "tax", e."sign" * d."total" AS "total",
        e."sign" * ${OTHER_IN_TOTAL} AS "other", e."sign" * (d."otherCost" - ${OTHER_IN_TOTAL}) AS "separate",
        e."sign" * COALESCE((SELECT SUM(o."amount") FROM "ReturnOffset" o WHERE o."returnDocumentId" = d."id"), 0) AS "offset",
        e."sign" * ${docMoney(back)} AS "refund", e."sign" * ${docMoney(back, sql`y."method" = 'POINT'`)} AS "points", ${REMARK}
      FROM ${docEvents({ ...ctx, values }, [side.back])} e JOIN "Document" d ON d."id" = e."docId" LEFT JOIN "Document" s ON s."id" = d."sourceId" ${partyJoin(side)}
      WHERE TRUE ${docWhere(values)}`,
  });
}

// ---------- RINCIAN PER BARANG ----------

/** Sama dengan diskonBaris di lib/core/format.ts: "10+5" atau "Rp2.000/satuan". */
const LINE_DISCOUNT = sql`CASE WHEN l."discountPerUnit" IS NULL THEN l."discount" ELSE 'Rp' || regexp_replace(
  translate(to_char(l."discountPerUnit", 'FM9,999,999,999,999,990.00'), ',.', '.,'), ',00$|(?<=,[0-9])0$', '') || '/satuan' END`;

/** Satu baris per barang pada faktur atau retur. */
export function lineReport(side: Side, types: DocType[], t: Texts, more: { time?: boolean; filters?: Filter[] } = {}) {
  return sqlReport({
    ...t,
    time: "period",
    branch: true,
    filters: [numberFilter, partyFilter(side), itemFilter, categoryFilter, warehouseFilter, ...(more.filters ?? [])],
    columns: [
      col("number", "Nomor"),
      col("day", "Tanggal", "date"),
      BRANCH,
      col("party", side.party),
      col("code", "Kode barang"),
      col("item", "Nama barang"),
      col("qty", "Jumlah", "qty"),
      col("unit", "Satuan"),
      col("price", "Harga (Rp)", "money"),
      col("discount", "Diskon (%)"),
      money("net", "Nilai bersih"),
      col("note", "Keterangan"),
    ],
    note: `${NOTE_VOID} Nilai bersih sudah dikurangi diskon baris dan diskon nota, tanpa pajak dan biaya lain, jadi jumlahnya sama dengan Nilai barang di laporan rekapnya.`,
    extra: EXTRA,
    order: sql`t."at", t."docId", t."sign" DESC, t."lineNo", t."id"`,
    row: docRow(side),
    query: ({ values, ...ctx }) => sql`
      SELECT l."id" || ':' || e."sign" AS "id", d."id" AS "docId", d."branchId", d."type", e."sign", e."at", e."branch", l."lineNo",
        d."number", ${dayOf(more.time)} AS "day", COALESCE(p."name", 'Umum') AS "party",
        i."code", i."name" AS "item", e."sign" * l."qty" AS "qty", u."name" AS "unit", l."price", ${LINE_DISCOUNT} AS "discount",
        e."sign" * l."netTotal" AS "net", ${REMARK}
      FROM ${docEvents({ ...ctx, values }, types)} e JOIN "Document" d ON d."id" = e."docId"
        JOIN "DocumentLine" l ON l."documentId" = d."id" JOIN "Item" i ON i."id" = l."itemId"
        JOIN "ItemUnit" iu ON iu."id" = l."itemUnitId" JOIN "Unit" u ON u."id" = iu."unitId" ${partyJoin(side)}
      WHERE TRUE ${docWhere(values)} ${itemWhere(values)}`,
  });
}

// ---------- PESANAN ----------

const stateFilter = (side: Side): Filter => ({
  type: "select",
  name: "status",
  label: "Status",
  all: "Semua, kecuali dibatalkan",
  options: [
    { value: "WAITING", label: `Belum ${side.moved}` },
    { value: "PARTIAL", label: `${side.moved[0].toUpperCase()}${side.moved.slice(1)} sebagian` },
    { value: "DONE", label: "Selesai" },
    { value: "CLOSED", label: "Ditutup" },
    { value: "VOID", label: "Dibatalkan" },
  ],
});
/** Sama dengan orderState di lib/purchase/orders.ts, dihitung di database. f = ringkasan baris pesanan. */
const STATE = sql`CASE WHEN d."status" = 'VOID' THEN 'VOID' WHEN f."full" THEN 'DONE' WHEN d."closedAt" IS NOT NULL THEN 'CLOSED' WHEN f."some" THEN 'PARTIAL' ELSE 'WAITING' END`;
const stateLabel = (side: Side) =>
  sql`CASE x."state" ${Prisma.join(
    (stateFilter(side) as { options: { value: string; label: string }[] }).options.map(
      (o) => sql`WHEN ${o.value} THEN ${o.label}::text`,
    ),
    " ",
  )} END`;
const orderFrom = (side: Side, ctx: ReportCtx) => sql`
  FROM ${branchTable(ctx)} JOIN "Document" d ON d."branchId" = b."id" AND d."type" = ${side.order}::"DocType" AND d."status" <> 'DRAFT'
    AND d."date" >= b."from" AND d."date" < b."until"
  JOIN LATERAL (SELECT bool_and(l."fulfilledQty" >= l."qty") AS "full", bool_or(l."fulfilledQty" > 0) AS "some",
      COALESCE(SUM(ROUND(l."netTotal" * l."fulfilledQty" / l."qty", 2)), 0) AS "done"
    FROM "DocumentLine" l WHERE l."documentId" = d."id") f ON TRUE ${partyJoin(side)}`;
const stateWhere = (v: string) => (v ? sql`x."state" = ${v}` : sql`x."state" <> 'VOID'`);
const NOTE_ORDER = (side: Side) =>
  `Pesanan menurut tanggal pesannya, dengan jumlah ${side.moved}, DP, dan status keadaan sekarang. Pesanan belum mempengaruhi stok dan buku besar, jadi yang dibatalkan tidak ikut dihitung.`;

export function orderReport(side: Side, t: Texts, more: { filters?: Filter[] } = {}) {
  return sqlReport({
    ...t,
    time: "period",
    branch: true,
    unit: "pesanan",
    filters: [numberFilter, partyFilter(side), stateFilter(side), warehouseFilter, ...(more.filters ?? [])],
    columns: [
      col("number", "Nomor"),
      col("day", "Tanggal", "date"),
      BRANCH,
      col("party", side.party),
      money("net", "Nilai barang"),
      money("tax", "Pajak"),
      money("other", "Biaya lain"),
      money("total", "Total"),
      money("done", `Nilai ${side.moved}`),
      money("left", "Nilai sisa"),
      money("deposit", "Sisa DP"),
      col("status", "Status"),
    ],
    note: `${NOTE_ORDER(side)} Nilai ${side.moved} dan nilai sisa tanpa pajak dan biaya lain.`,
    extra: EXTRA,
    order: sql`t."at", t."docId"`,
    row: docRow(side),
    query: (ctx) => sql`
      SELECT x.*, x."net" - x."done" AS "left", ${stateLabel(side)} AS "status" FROM (
        SELECT d."id"::text AS "id", d."id" AS "docId", d."branchId", d."type", 1 AS "sign", d."date" AS "at", b."name" AS "branch",
          d."number", ${localText(sql`d."date"`)} AS "day", p."name" AS "party",
          ${NET} AS "net", d."tax", d."otherCost" AS "other", d."total", f."done", ${STATE} AS "state",
          COALESCE((SELECT SUM(CASE WHEN y."direction" = ${side.forward}::"PayDirection" THEN a."amount" ELSE -a."amount" END)
            FROM "PaymentAllocation" a JOIN "Payment" y ON y."id" = a."paymentId" WHERE a."documentId" = d."id"), 0)
          - COALESCE((SELECT SUM(u."amount") FROM "DepositUsage" u JOIN "Document" v ON v."id" = u."invoiceDocumentId"
            WHERE u."orderDocumentId" = d."id" AND v."status" = 'POSTED'), 0) AS "deposit"
        ${orderFrom(side, ctx)} WHERE TRUE ${docWhere(ctx.values)}
      ) x WHERE ${stateWhere(ctx.values.status)}`,
  });
}

export function orderLineReport(side: Side, t: Texts) {
  return sqlReport({
    ...t,
    time: "period",
    branch: true,
    filters: [numberFilter, partyFilter(side), itemFilter, categoryFilter, stateFilter(side)],
    columns: [
      col("number", "Nomor"),
      col("day", "Tanggal", "date"),
      BRANCH,
      col("party", side.party),
      col("code", "Kode barang"),
      col("item", "Nama barang"),
      col("unit", "Satuan"),
      col("qty", "Dipesan", "qty"),
      col("moved", side.moved[0].toUpperCase() + side.moved.slice(1), "qty"),
      col("rest", "Sisa", "qty"),
      money("net", "Nilai pesanan"),
      money("left", "Nilai sisa"),
      col("status", "Status pesanan"),
    ],
    note: `${NOTE_ORDER(side)} Nilai tanpa pajak dan biaya lain.`,
    extra: EXTRA,
    order: sql`t."at", t."docId", t."lineNo", t."id"`,
    row: docRow(side),
    query: (ctx) => sql`
      SELECT x.*, ${stateLabel(side)} AS "status" FROM (
        SELECT l."id"::text AS "id", d."id" AS "docId", d."branchId", d."type", 1 AS "sign", d."date" AS "at", b."name" AS "branch", l."lineNo",
          d."number", ${localText(sql`d."date"`)} AS "day", p."name" AS "party", i."code", i."name" AS "item", u."name" AS "unit",
          l."qty", l."fulfilledQty" AS "moved", l."qty" - l."fulfilledQty" AS "rest",
          l."netTotal" AS "net", l."netTotal" - ROUND(l."netTotal" * l."fulfilledQty" / l."qty", 2) AS "left", ${STATE} AS "state"
        ${orderFrom(side, ctx)} JOIN "DocumentLine" l ON l."documentId" = d."id" JOIN "Item" i ON i."id" = l."itemId"
          JOIN "ItemUnit" iu ON iu."id" = l."itemUnitId" JOIN "Unit" u ON u."id" = iu."unitId"
        WHERE TRUE ${docWhere(ctx.values)} ${itemWhere(ctx.values)}
      ) x WHERE ${stateWhere(ctx.values.status)}`,
  });
}

// ---------- PEMBELIAN ----------

export const BUY: Side = {
  party: "Supplier",
  partySql: { table: sql`"Supplier"`, id: sql`d."supplierId"` },
  order: "PURCHASE_ORDER",
  invoices: ["PURCHASE"],
  back: "PURCHASE_RETURN",
  forward: "OUT",
  moved: "diterima",
  debt: "Hutang",
  pages: {
    PURCHASE_ORDER: { path: "/pembelian/pesanan", permission: "pesananbeli.view" },
    PURCHASE: { path: "/pembelian/faktur", permission: "pembelian.view" },
    PURCHASE_RETURN: { path: "/pembelian/retur", permission: "returbeli.view" },
    OPENING_PAYABLE: { path: "/saldo-awal/hutang", permission: "saldohutang.view" },
  },
};
/** Pengguna yang pernah membuat dokumen jenis ini di cabang itu (saringan User di laporan iPOS). */
export const creatorFilter = (types: DocType[]): Filter => ({
  type: "select",
  name: "pembuat",
  label: "Pembuat",
  all: "Semua pengguna",
  options: async (db, branches) =>
    (
      await db.user.findMany({
        where: { documents: { some: { branchId: { in: branches.map((b) => b.id) }, type: { in: types } } } },
        select: { id: true, username: true },
        orderBy: { username: "asc" },
      })
    ).map((u) => ({ value: String(u.id), label: u.username })),
});

export const PURCHASE_REPORTS: ReportDef[] = [
  orderReport(
    BUY,
    {
      slug: "pesanan",
      title: "Laporan Pesanan Pembelian",
      description: "Pesanan ke supplier beserta nilai yang sudah diterima, sisanya, dan sisa DP.",
    },
    { filters: [creatorFilter(["PURCHASE_ORDER"])] },
  ),
  orderLineReport(BUY, {
    slug: "pesanan-rincian",
    title: "Laporan Pesanan Pembelian per Barang",
    description: "Jumlah dipesan, diterima, dan sisa untuk tiap barang pesanan.",
  }),
  invoiceReport(
    BUY,
    {
      slug: "pembelian",
      title: "Laporan Pembelian",
      description: "Faktur pembelian: nilai barang, pajak, biaya, pembayaran, dan hutangnya.",
    },
    { filters: [creatorFilter(["PURCHASE"])] },
  ),
  lineReport(
    BUY,
    ["PURCHASE"],
    {
      slug: "pembelian-rincian",
      title: "Laporan Pembelian per Barang",
      description: "Setiap barang yang dibeli beserta jumlah, harga, diskon, dan nilai bersihnya.",
    },
    { filters: [creatorFilter(["PURCHASE"])] },
  ),
  returnReport(
    BUY,
    {
      slug: "retur",
      title: "Laporan Retur Pembelian",
      description: "Barang yang dikembalikan ke supplier: nilai, potongan hutang, dan uang yang kembali.",
    },
    { filters: [creatorFilter(["PURCHASE_RETURN"])] },
  ),
  lineReport(
    BUY,
    ["PURCHASE_RETURN"],
    {
      slug: "retur-rincian",
      title: "Laporan Retur Pembelian per Barang",
      description: "Setiap barang yang diretur ke supplier beserta jumlah dan nilai bersihnya.",
    },
    { filters: [creatorFilter(["PURCHASE_RETURN"])] },
  ),
];

// ---------- PENJUALAN ----------

export const SELL: Side = {
  party: "Pelanggan",
  partySql: { table: sql`"Customer"`, id: sql`d."customerId"` },
  order: "SALES_ORDER",
  invoices: ["SALE", "POS_SALE"],
  back: "SALES_RETURN",
  forward: "IN",
  moved: "dikirim",
  debt: "Piutang",
  pages: {
    SALES_ORDER: { path: "/penjualan/pesanan", permission: "pesananjual.view" },
    SALE: { path: "/penjualan/faktur", permission: "penjualan.view" },
    // tanpa hak membatalkan, halaman nota hanya membuka nota milik sendiri
    POS_SALE: { path: "/kasir/nota", permission: "kasir.delete" },
    SALES_RETURN: { path: "/penjualan/retur", permission: "returjual.view" },
    OPENING_RECEIVABLE: { path: "/saldo-awal/piutang", permission: "saldopiutang.view" },
  },
};
export const saleKindFilter: Filter = {
  type: "select",
  name: "macam",
  label: "Asal penjualan",
  all: "Kasir dan faktur",
  options: [
    { value: "POS_SALE", label: "Kasir" },
    { value: "SALE", label: "Faktur" },
  ],
};
export const salespersonFilter: Filter = {
  type: "select",
  name: "sales",
  label: "Sales",
  all: "Semua sales",
  options: async (db) =>
    (
      await db.salesperson.findMany({ select: { id: true, name: true }, orderBy: [{ name: "asc" }, { id: "asc" }] })
    ).map((x) => ({ value: String(x.id), label: x.name })),
};
/** Wilayah dulu, lalu sub wilayahnya. */
export const regionFilter: Filter = {
  type: "select",
  name: "wilayah",
  label: "Wilayah",
  all: "Semua wilayah",
  options: async (db) => {
    const rows = await db.region.findMany({
      select: { id: true, name: true, parent: { select: { name: true } } },
      orderBy: [{ name: "asc" }, { id: "asc" }],
    });
    const list = rows.map((r) => ({
      value: String(r.id),
      label: r.parent ? `${r.parent.name} / ${r.name}` : r.name,
    }));
    return [{ value: NONE, label: "Tanpa wilayah" }, ...list.sort((a, b) => a.label.localeCompare(b.label, "id"))];
  },
};
/** Pengguna yang pernah menjual di cabang itu, termasuk yang aksesnya sudah dicabut. */
const cashierFilter: Filter = {
  type: "select",
  name: "pembuat",
  label: "Kasir / pembuat",
  all: "Semua pengguna",
  options: async (db, branches) =>
    (
      await db.user.findMany({
        where: {
          documents: { some: { branchId: { in: branches.map((b) => b.id) }, type: { in: ["SALE", "POS_SALE"] } } },
        },
        select: { id: true, username: true },
        orderBy: { username: "asc" },
      })
    ).map((u) => ({ value: String(u.id), label: u.username })),
};
export const SALE_FILTERS = [saleKindFilter, salespersonFilter, regionFilter, cashierFilter];

export const SALES_REPORTS: ReportDef[] = [
  orderReport(
    SELL,
    {
      slug: "pesanan",
      title: "Laporan Pesanan Penjualan",
      description: "Pesanan pelanggan beserta nilai yang sudah dikirim, sisanya, dan sisa DP.",
    },
    { filters: [salespersonFilter] },
  ),
  orderLineReport(SELL, {
    slug: "pesanan-rincian",
    title: "Laporan Pesanan Penjualan per Barang",
    description: "Jumlah dipesan, dikirim, dan sisa untuk tiap barang pesanan.",
  }),
  invoiceReport(
    SELL,
    {
      slug: "penjualan",
      title: "Laporan Penjualan",
      description: "Nota kasir dan faktur penjualan: nilai barang, pajak, pembayaran, dan piutangnya.",
    },
    { points: true, time: true, filters: SALE_FILTERS },
  ),
  lineReport(
    SELL,
    ["SALE", "POS_SALE"],
    {
      slug: "penjualan-rincian",
      title: "Laporan Penjualan Rinci",
      description: "Setiap barang di tiap nota dan faktur beserta jumlah, harga, diskon, dan nilai bersihnya.",
    },
    { time: true, filters: SALE_FILTERS },
  ),
  returnReport(
    SELL,
    {
      slug: "retur",
      title: "Laporan Retur Penjualan",
      description: "Barang yang dikembalikan pelanggan: nilai, potongan piutang, dan uang yang dikembalikan.",
    },
    { points: true, filters: [salespersonFilter] },
  ),
  lineReport(SELL, ["SALES_RETURN"], {
    slug: "retur-rincian",
    title: "Laporan Retur Penjualan per Barang",
    description: "Setiap barang yang diretur pelanggan beserta jumlah dan nilai bersihnya.",
  }),
];
