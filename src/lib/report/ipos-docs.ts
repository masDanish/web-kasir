// Laporan pesanan, faktur, dan retur dengan susunan iPOS: Rekap, Detail, Harian, dan per barang. Dipakai pembelian dan penjualan.
// Kejadiannya dari docEvents, jadi dokumen batal tetap tampil di tanggal aslinya lalu dikurangkan di tanggal batalnya.
import { Prisma, type DocType } from "../../generated/prisma/client";
import { between, localText } from "./context";
import {
  BUY,
  contains,
  creatorFilter,
  dayOf,
  DEPOSIT,
  docEvents,
  docRow,
  EXTRA,
  LINE_DISCOUNT,
  NET,
  NOTE_VOID,
  orderFrom,
  OTHER_IN_TOTAL,
  regionWhere,
  saleKindFilter,
  SELL,
  type Side,
  STATE,
  stateFilter,
  stateWhere,
  warehouseFilter,
} from "./documents";
import { cellText, dayText } from "./format";
import {
  BASE_UNIT,
  BRANCH,
  brandRange,
  categoryRange,
  col,
  customerRange,
  itemRange,
  numberRange,
  salesRanges,
  salesWhere,
  sorting,
  sum,
  supplierRange,
  typeFilter,
  typeWhere,
} from "./parts";
import { sqlReport, type GroupLevel, type Raw, type SqlColumn } from "./sql-report";
import type { Filter, ReportCtx, ReportDef, ReportMenu } from "./types";

const sql = Prisma.sql;
const none = Prisma.empty;
type Sql = Prisma.Sql;

const rupiah = (v: Raw[string]) => cellText(v === null ? "0" : String(v), "money");
export const EVENT_ORDER = sql`t."at", t."docId", t."sign" DESC`;
const party = (s: Side) => ({
  code: s === BUY ? "Kode Supp." : "Kode Pel.",
  range: s === BUY ? supplierRange : customerRange,
  key: s === BUY ? "supp" : "pel",
});
const back = (s: Side) => (s.forward === "IN" ? "OUT" : "IN");

export const taxedFilter: Filter = { type: "check", name: "pajak", label: "Hanya tampil yang kena pajak" };
const noteFilter: Filter = { type: "text", name: "ket", label: "Keterangan" };
const deliveryRange: Filter = { type: "range", name: "kirim", label: "Tgl Kirim", input: "date" };
/** Modul Penjualan, Kasir, atau semuanya. */
export const moduleFilter = {
  ...saleKindFilter,
  label: "Modul",
  all: "Semua",
  options: [
    { value: "SALE", label: "Penjualan" },
    { value: "POS_SALE", label: "Kasir" },
  ],
} as Filter;

const docWhere = (s: Side, v: Record<string, string>) => sql`
  ${between(v, "no", sql`d."number"`)} ${between(v, party(s).key, sql`p."code"`)}
  ${v.gudang ? sql`AND d."warehouseId" = ${Number(v.gudang)}` : none} ${v.pembuat ? sql`AND d."userId" = ${Number(v.pembuat)}` : none}
  ${v.macam ? sql`AND d."type" = ${v.macam}::"DocType"` : none} ${v.pajak ? sql`AND d."tax" <> 0` : none}
  ${contains(v.ket ?? "", sql`d."note"`)} ${salesWhere(v)} ${s === SELL ? regionWhere(v.wilayah) : none}
  ${v.kirim1 ? sql`AND ${localText(sql`d."deliveryDate"`)} >= ${v.kirim1}` : none} ${v.kirim2 ? sql`AND ${localText(sql`d."deliveryDate"`)} <= ${v.kirim2}` : none}`;

/**
 * Satu baris per kejadian dokumen dengan uang yang dibayar saat itu juga. cash + debit + card + rest + debt = total.
 * Pembelian: semua uang di faktur masuk cash dan rest = DP. Penjualan: rest = QRIS, transfer, e-money, poin, dan DP.
 * Retur: cash = uang yang kembali, debt = yang memotong hutang atau piutang, rest = kembali jadi poin.
 */
export function docRows(s: Side, ctx: ReportCtx, types: DocType[]): Sql {
  const isBack = types[0] === s.back;
  const direction = isBack ? back(s) : s.forward;
  const only = (methods: Sql) => sql`COALESCE(SUM(a."amount") FILTER (WHERE y."method" ${methods}), 0)`;
  const paid = isBack
    ? sql`${only(sql`<> 'POINT'`)} AS "cash", 0::numeric AS "debit", 0::numeric AS "card", ${only(sql`= 'POINT'`)} AS "rest"`
    : s === BUY
      ? sql`COALESCE(SUM(a."amount"), 0) AS "cash", 0::numeric AS "debit", 0::numeric AS "card", 0::numeric AS "rest"`
      : sql`${only(sql`= 'CASH'`)} AS "cash", ${only(sql`= 'DEBIT_CARD'`)} AS "debit", ${only(sql`= 'CREDIT_CARD'`)} AS "card",
          ${only(sql`NOT IN ('CASH', 'DEBIT_CARD', 'CREDIT_CARD')`)} AS "rest"`;
  const signed = (v: Sql) => sql`e."sign" * ${v}`;
  // baris retur sudah bersih dari potongan nota dan pajak, sedangkan subtotal retur tanpa faktur belum
  const sub = isBack ? sql`q."lines"` : sql`d."subtotal"`;
  return sql`
    SELECT d."id" || ':' || e."sign" AS "id", d."id" AS "docId", d."branchId", d."type", e."sign", e."at", e."branch", d."number", ${dayOf(true)} AS "time",
      ${localText(sql`e."at"`, false, sql`e."tz"`)} AS "day", w."code" AS "dept", COALESCE(p."id", 0) AS "partyId", COALESCE(p."code", 'UMUM') AS "partyCode",
      COALESCE(p."name", 'Umum') AS "party", p."address", ${s === SELL ? sql`p."regionId"` : sql`NULL::int`} AS "regionId", ${signed(sql`q."qty"`)} AS "items",
      ${signed(sub)} AS "sub", ${signed(sql`c."cut"`)} AS "cut", COALESCE(ROUND(c."cut" * 100 / NULLIF(${sub}, 0), 2), 0) AS "pct",
      ${signed(sql`d."tax"`)} AS "tax", ${signed(OTHER_IN_TOTAL)} AS "other", ${signed(sql`d."rounding"`)} AS "round", ${signed(sql`d."total"`)} AS "total",
      ${signed(sql`y."cash"`)} AS "cash", ${signed(sql`y."debit"`)} AS "debit", ${signed(sql`y."card"`)} AS "card",
      ${signed(sql`(y."rest" + ${isBack ? sql`0` : DEPOSIT})`)} AS "rest",
      ${signed(sql`(d."total" - y."cash" - y."debit" - y."card" - y."rest" - ${isBack ? sql`0` : DEPOSIT})`)} AS "debt",
      ${signed(sql`d."storeCost"`)} AS "store", n."id" AS "salesId", n."code" AS "salesCode", n."name" AS "sales"
    FROM ${docEvents(ctx, types)} e JOIN "Document" d ON d."id" = e."docId" LEFT JOIN "Warehouse" w ON w."id" = d."warehouseId"
      LEFT JOIN ${s.partySql.table} p ON p."id" = ${s.partySql.id}
      LEFT JOIN "DocumentSales" ds ON ds."documentId" = d."id" AND ds."position" = 1 LEFT JOIN "Salesperson" n ON n."id" = ds."salespersonId"
      CROSS JOIN LATERAL (SELECT COALESCE(SUM(l."qty"), 0) AS "qty", COALESCE(SUM(l."total"), 0) AS "lines" FROM "DocumentLine" l WHERE l."documentId" = d."id") q
      CROSS JOIN LATERAL (SELECT ${sub} - ${NET} - CASE WHEN d."taxMode" = 'INCLUDE' THEN d."tax" ELSE 0 END AS "cut") c
      CROSS JOIN LATERAL (SELECT ${paid} FROM "PaymentAllocation" a JOIN "Payment" y ON y."id" = a."paymentId"
        WHERE a."documentId" = d."id" AND y."direction" = ${direction}::"PayDirection" AND starts_with(y."number", d."number" || '-')) y
    WHERE TRUE ${docWhere(s, ctx.values)}`;
}
/** Pesanan: tanpa uang, dengan jumlah yang sudah diterima atau dikirim. Yang dibatalkan hanya tampil bila diminta. */
function orderRows(s: Side, ctx: ReportCtx): Sql {
  return sql`
    SELECT x.* FROM (
      SELECT d."id" || ':1' AS "id", d."id" AS "docId", d."branchId", d."type", 1 AS "sign", d."date" AS "at", b."name" AS "branch", d."number",
        ${localText(sql`d."date"`)} AS "day", ${localText(sql`d."deliveryDate"`)} AS "sendDay", w."code" AS "dept", p."code" AS "partyCode", p."name" AS "party", p."address",
        q."qty" AS "items", q."moved", d."subtotal" AS "sub", c."cut", COALESCE(ROUND(c."cut" * 100 / NULLIF(d."subtotal", 0), 2), 0) AS "pct", d."tax", d."otherCost" AS "other",
        d."rounding" AS "round", d."total", ${STATE} AS "state"
      ${orderFrom(s, ctx)} LEFT JOIN "Warehouse" w ON w."id" = d."warehouseId"
        CROSS JOIN LATERAL (SELECT d."subtotal" - ${NET} - CASE WHEN d."taxMode" = 'INCLUDE' THEN d."tax" ELSE 0 END AS "cut") c
        CROSS JOIN LATERAL (SELECT COALESCE(SUM(l."qty"), 0) AS "qty", COALESCE(SUM(l."fulfilledQty"), 0) AS "moved" FROM "DocumentLine" l WHERE l."documentId" = d."id") q
      WHERE TRUE ${docWhere(s, ctx.values)}
        ${
          ctx.values.item1 || ctx.values.item2
            ? sql`AND EXISTS (SELECT 1 FROM "DocumentLine" l JOIN "Item" i ON i."id" = l."itemId" WHERE l."documentId" = d."id" ${between(ctx.values, "item", sql`i."code"`)})`
            : none
        }
    ) x WHERE ${stateWhere(ctx.values.status)}`;
}

// ---------- REKAP DAN DETAIL ----------

type Kind = {
  slug: string;
  kind: string;
  title: string;
  description: string;
  side: Side;
  types: DocType[]; // satu jenis pesanan, atau faktur, atau retur
  filters: Filter[];
  clock?: boolean;
  byDelivery?: boolean; // pesanan diurutkan menurut tanggal kirim
};
const rowsOf = (k: Pick<Kind, "side" | "types">, ctx: ReportCtx) =>
  k.types[0] === k.side.order ? orderRows(k.side, ctx) : docRows(k.side, ctx, k.types);
const orderOf = (k: Kind) => (k.byDelivery ? sql`t."sendDay" NULLS LAST, ${EVENT_ORDER}` : EVENT_ORDER);
const moneyNames = (k: Kind) =>
  k.types[0] === k.side.back
    ? { cash: "Bayar Tunai", debt: "Potong Kredit", rest: k.side === SELL ? "Kembali Poin" : null }
    : { cash: "Bayar Tunai", debt: "Bayar Kredit", rest: k.side === SELL ? "Lainnya" : "Potong DP" };
const NOTE_REST = "Lainnya adalah QRIS, transfer, e-money, poin, dan DP.";

/** Kotak Total Keseluruhan. `once` = syarat supaya nilai dokumen dihitung sekali walau dokumennya punya banyak baris. */
const grandOf = (k: Kind, once: Sql) => {
  const of = (label: string, field: string, kind?: "qty") => ({
    label,
    kind,
    value: sql`SUM(t.${Prisma.raw(`"${field}"`)}) FILTER (WHERE ${once})`,
  });
  const order = k.types[0] === k.side.order;
  const n = moneyNames(k);
  return [
    of("Jumlah Item", "items", "qty"),
    ...(order ? [of("Jumlah Terima", "moved", "qty")] : []),
    of("Sub Total", "sub"),
    of("Potongan", "cut"),
    of("Pajak", "tax"),
    of("Biaya Lain", "other"),
    ...(k.side === SELL && !order ? [of("Pembulatan", "round")] : []),
    of("Total Akhir", "total"),
    ...(order ? [] : [of(n.cash, "cash"), of(n.debt, "debt")]),
  ];
};

function recap(k: Kind): ReportDef {
  const isOrder = k.types[0] === k.side.order;
  const n = moneyNames(k);
  const sale = k.side === SELL && !isOrder && k.types[0] !== k.side.back;
  return sqlReport({
    slug: k.slug,
    kind: k.kind,
    title: k.title,
    description: k.description,
    time: "period",
    clock: k.clock,
    branch: true,
    unit: isOrder ? "pesanan" : "transaksi",
    filters: k.filters,
    columns: [
      col("number", "No Transaksi"),
      col(isOrder ? "day" : "time", "Tanggal", "date"),
      BRANCH,
      ...(isOrder && k.side === SELL ? [col("sendDay", "Tgl Kirim", "date")] : []),
      col("dept", "Dept."),
      col("partyCode", party(k.side).code),
      sum("items", "Jml Item", "qty"),
      ...(isOrder ? [sum("moved", "Jml Terima", "qty")] : []),
      sum("sub", "Sub Total"),
      col("pct", "Pot. %", "qty"),
      sum("tax", "Pajak"),
      sum("other", "Biaya Lain"),
      ...(sale ? [sum("round", "Pembulatan")] : []),
      sum("total", "Total Akhir"),
      ...(isOrder
        ? []
        : [
            sum("cash", n.cash),
            sum("debt", n.debt),
            ...(sale ? [sum("debit", "K. Debit"), sum("card", "K. Kredit")] : []),
            ...(n.rest ? [sum("rest", n.rest)] : []),
          ]),
    ],
    grand: grandOf(k, sql`TRUE`),
    note: isOrder ? undefined : `${NOTE_VOID}${sale ? ` ${NOTE_REST}` : ""}`,
    extra: [...EXTRA],
    order: orderOf(k),
    row: docRow(k.side),
    query: (ctx) => rowsOf(k, ctx),
  });
}

function detail(k: Kind): ReportDef {
  const isOrder = k.types[0] === k.side.order;
  return sqlReport({
    slug: k.slug,
    kind: k.kind,
    title: k.title,
    description: k.description,
    time: "period",
    clock: k.clock,
    branch: true,
    unit: "barang",
    filters: k.filters,
    columns: [
      col("lineNo", "No."),
      col("code", "Kd. Item"),
      col("item", "Nama Item"),
      sum("qty", "Jml", "qty"),
      ...(isOrder ? [sum("lineMoved", "Terima", "qty")] : []),
      col("unit", "Satuan"),
      col("price", "Harga", "money"),
      col("discount", "Pot. %"),
      sum("lineTotal", "Total"),
    ],
    groups: [
      {
        key: "docKey",
        row: true,
        head: (r) =>
          [
            r.number,
            dayText(String(r.day)),
            r.dept,
            `${r.partyCode} ${r.party}`,
            r.address,
            r.sendDay && `Tgl Kirim ${dayText(String(r.sendDay))}`,
            r.sign === "-1" && "BATAL",
          ]
            .filter(Boolean)
            .join("  |  "),
        note: (r) =>
          `Pot.: ${rupiah(r.cut)}   Pajak: ${rupiah(r.tax)}   Biaya: ${rupiah(r.other)}   ${r.round && Number(r.round) ? `Pembulatan: ${rupiah(r.round)}   ` : ""}Total Akhir: ${rupiah(r.total)}`,
      },
    ],
    grand: grandOf(k, sql`t."first"`),
    note: isOrder ? undefined : NOTE_VOID,
    extra: [
      ...EXTRA,
      ...[
        "docKey",
        "number",
        "day",
        "dept",
        "partyCode",
        "party",
        "address",
        "sendDay",
        "cut",
        "tax",
        "other",
        "round",
        "total",
      ],
    ],
    order: sql`${orderOf(k)}, t."lineNo", t."lineId"`,
    row: docRow(k.side),
    query: (ctx) => sql`
      SELECT l."id" || ':' || x."sign" AS "id", l."id" AS "lineId", x."id" AS "docKey", x."docId", x."branchId", x."type", x."sign", x."at", x."number", x."day", x."dept",
        x."partyCode", x."party", x."address", ${isOrder ? sql`x."sendDay", x."moved"` : sql`NULL::text AS "sendDay", x."cash", x."debt"`}, x."items", x."sub", x."cut", x."tax", x."other", x."round", x."total",
        ROW_NUMBER() OVER (PARTITION BY x."id" ORDER BY l."lineNo", l."id") = 1 AS "first", l."lineNo", i."code", i."name" AS "item",
        x."sign" * l."qty" AS "qty", l."fulfilledQty" AS "lineMoved", u."name" AS "unit", l."price", ${LINE_DISCOUNT} AS "discount", x."sign" * l."total" AS "lineTotal"
      FROM (${rowsOf(k, ctx)}) x JOIN "DocumentLine" l ON l."documentId" = x."docId" JOIN "Item" i ON i."id" = l."itemId"
        JOIN "ItemUnit" iu ON iu."id" = l."itemUnitId" JOIN "Unit" u ON u."id" = iu."unitId"`,
  });
}

// ---------- UANG PER HARI, PELANGGAN, SALES, WILAYAH ----------

export const PAID: SqlColumn[] = [
  sum("cash", "Jml Bayar Tunai"),
  sum("debt", "Jml Bayar Kredit"),
  sum("debit", "Jml Bayar K.Debit"),
  sum("card", "Jml Bayar K.Kredit"),
  sum("rest", "Lainnya"),
];
export const PAID_SUMS = sql`SUM(x."total") AS "total", SUM(x."cash") AS "cash", SUM(x."debt") AS "debt", SUM(x."debit") AS "debit", SUM(x."card") AS "card", SUM(x."rest") AS "rest"`;

type MoneyKind = Pick<Kind, "slug" | "kind" | "title" | "description" | "filters" | "clock">;
const base = (k: MoneyKind) => ({ ...k, time: "period" as const, branch: true, note: `${NOTE_VOID} ${NOTE_REST}` });
export const saleRows = (ctx: ReportCtx) => docRows(SELL, ctx, SELL.invoices);

function daily(s: Side, k: MoneyKind): ReportDef {
  return sqlReport({
    ...base(k),
    note: s === SELL ? base(k).note : `${NOTE_VOID} Pelunasan hutang sesudahnya tidak termasuk.`,
    unit: "hari",
    columns: [
      col("day", "Tanggal", "date"),
      sum("docs", "Jml Trs", "qty"),
      sum("total", "Total Transaksi"),
      ...(s === SELL ? PAID : [PAID[0], PAID[1], sum("rest", "Potong DP")]),
    ],
    order: sql`t."day"`,
    query: (ctx) => sql`
      SELECT x."day" AS "id", x."day", SUM(x."sign") AS "docs", ${PAID_SUMS} FROM (${docRows(s, ctx, s.invoices)}) x GROUP BY x."day"`,
  });
}
/** Penjualan per pelanggan atau per Sales 1; rincinya satu baris per nota. */
function salesBy(who: "pelanggan" | "sales", rinci: boolean, k: MoneyKind): ReportDef {
  const sales = who === "sales";
  const [id, code, name] = sales
    ? [sql`x."salesId"`, sql`x."salesCode"`, sql`x."sales"`]
    : [sql`x."partyId"`, sql`x."partyCode"`, sql`x."party"`];
  const label = sales ? "Sales" : "Pelanggan";
  const only = sales ? sql`WHERE x."salesId" IS NOT NULL` : none;
  const note = sales
    ? `${base(k).note} Menurut Sales 1; nota tanpa sales tidak tampil, seperti di iPOS.`
    : base(k).note;
  if (!rinci)
    return sqlReport({
      ...base(k),
      note,
      unit: label.toLowerCase(),
      columns: [col("name", label), col("code", "Kode"), sum("total", "Total Transaksi"), ...PAID],
      order: sql`t."name", t."id"`,
      query: (ctx) => sql`
        SELECT ${id}::text AS "id", ${code} AS "code", ${name} AS "name", ${PAID_SUMS} FROM (${saleRows(ctx)}) x ${only} GROUP BY ${id}, ${code}, ${name}`,
    });
  return sqlReport({
    ...base(k),
    note,
    unit: "transaksi",
    columns: [
      col("number", "No Transaksi"),
      col("time", "Tanggal", "date"),
      BRANCH,
      sum("total", "Total Transaksi"),
      ...PAID,
    ],
    groups: [{ key: "groupId", head: (r) => `${label}: ${r.code} ${r.name}` }],
    extra: [...EXTRA, "groupId", "code", "name"],
    order: sql`t."name", t."groupId", ${EVENT_ORDER}`,
    row: docRow(SELL),
    query: (ctx) =>
      sql`SELECT x.*, ${id} AS "groupId", ${code} AS "code", ${name} AS "name" FROM (${saleRows(ctx)}) x ${only}`,
  });
}
const salesByParty = (k: MoneyKind) =>
  sqlReport({
    ...base(k),
    note: `${NOTE_VOID} Menurut Sales 1; nota tanpa sales tidak tampil, seperti di iPOS.`,
    unit: "transaksi",
    columns: [
      col("number", "No Transaksi"),
      col("party", "Pelanggan"),
      col("time", "Tanggal", "date"),
      BRANCH,
      sum("total", "Total Transaksi"),
    ],
    groups: [{ key: "salesId", head: (r) => `Sales: ${r.salesCode} ${r.sales}` }],
    extra: [...EXTRA, "salesId", "salesCode", "sales"],
    order: sql`t."sales", t."salesId", t."party", t."partyId", ${EVENT_ORDER}`,
    row: docRow(SELL),
    query: (ctx) => sql`SELECT x.* FROM (${saleRows(ctx)}) x WHERE x."salesId" IS NOT NULL`,
  });

// ---------- PER ITEM ----------

type By = "jenis" | "merek" | "pihak" | "sales" | "supplier";
const BY: Record<By, { id: Sql; code: Sql; name: Sql; label: (s: Side) => string; empty: string }> = {
  jenis: {
    id: sql`i."categoryId"`,
    code: sql`NULL::text`,
    name: sql`c."name"`,
    label: () => "Jenis",
    empty: "Tanpa jenis",
  },
  merek: {
    id: sql`i."brandId"`,
    code: sql`NULL::text`,
    name: sql`m."name"`,
    label: () => "Merek",
    empty: "Tanpa merek",
  },
  pihak: { id: sql`x."partyId"`, code: sql`x."partyCode"`, name: sql`x."party"`, label: (s) => s.party, empty: "Umum" },
  sales: {
    id: sql`x."salesId"`,
    code: sql`x."salesCode"`,
    name: sql`x."sales"`,
    label: () => "Sales",
    empty: "Tanpa sales",
  },
  supplier: {
    id: sql`i."supplierId"`,
    code: sql`s."code"`,
    name: sql`s."name"`,
    label: () => "Supplier",
    empty: "Tanpa supplier",
  },
};
const itemSort = sorting({
  kode: ["Kode Item", sql`t."code"`],
  nama: ["Nama Item", sql`t."name"`],
  jenis: ["Jenis", sql`t."category"`],
  jumlah: ["Jumlah", sql`t."qty"`],
});
function perItem(p: {
  slug: string;
  kind: string;
  title: string;
  side: Side;
  types: DocType[];
  by?: By[];
  daily?: boolean;
  base?: boolean; // jumlah dalam satuan dasar, satu baris per barang
  brand?: boolean; // kolom Merek
  flat?: boolean; // kelompoknya hanya menjadi kolom, tanpa judul dan jumlah
  filters: Filter[];
}): ReportDef {
  const by = p.by ?? [];
  const groups: GroupLevel[] = by.map((b, n) => ({
    key: `g${n}`,
    head: (r) => `${BY[b].label(p.side)}: ${[r[`c${n}`], r[`n${n}`] ?? BY[b].empty].filter(Boolean).join(" ")}`,
    foot: by.length > 1 ? `Sub Total ${BY[b].label(p.side)}` : "Total",
  }));
  const field = (prefix: string, n: number) => Prisma.raw(`"${prefix}${n}"`);
  return sqlReport({
    slug: p.slug,
    kind: p.kind,
    title: p.title,
    description: `${p.title} dengan jumlah dan total harganya.`,
    time: "period",
    branch: true,
    unit: "item",
    filters: [...p.filters, ...itemSort.filters],
    columns: [
      ...(p.daily ? [col("day", "Tanggal", "date")] : []),
      col("code", "Kode Item"),
      col("name", "Nama Item"),
      ...(p.flat ? [col("n0", "Supplier")] : []),
      col("category", "Jenis"),
      ...(p.brand ? [col("brand", "Merek")] : []),
      sum("qty", "Jumlah", "qty"),
      col("unit", p.base ? "Satuan Dsr" : "Satuan"),
      sum("net", "Total Harga"),
    ],
    groups: p.flat ? [] : groups,
    extra: by.flatMap((_, n) => [`g${n}`, `c${n}`, `n${n}`]),
    note: `${NOTE_VOID} Total harga sesudah potongan baris, sebelum potongan nota, pajak, dan biaya lain, jadi jumlahnya sama dengan Sub Total di laporan rekap.${by.includes("sales") ? " Menurut Sales 1; transaksi tanpa sales tidak tampil." : ""}`,
    order: (
      ctx,
    ) => sql`${by.length ? sql`${Prisma.join(by.map((_, n) => sql`t.${field("n", n)} NULLS FIRST, t.${field("g", n)} NULLS FIRST`))},` : none}
      ${p.daily ? sql`t."day",` : none} ${itemSort.order(ctx)}, t."code", t."unit", t."id"`,
    query: (ctx) => {
      const v = ctx.values;
      const keys = by.map(
        (b, n) =>
          sql`, ${BY[b].id} AS ${field("g", n)}, ${BY[b].code} AS ${field("c", n)}, ${BY[b].name} AS ${field("n", n)}`,
      );
      const day = p.daily ? sql`x."day"` : sql`''::text`;
      const unit = p.base ? sql`0` : sql`l."itemUnitId"`;
      return sql`
        SELECT concat_ws(':', g."itemId", g."unitKey", g."day" ${by.length ? sql`, ${Prisma.join(by.map((_, n) => sql`COALESCE(g.${field("g", n)}, 0)`))}` : none}) AS "id", g.*,
          i."code", i."name", c."name" AS "category", m."name" AS "brand",
          ${p.base ? BASE_UNIT : sql`(SELECT u."name" FROM "ItemUnit" iu JOIN "Unit" u ON u."id" = iu."unitId" WHERE iu."id" = g."unitKey")`} AS "unit"
        FROM (
          SELECT l."itemId", ${unit} AS "unitKey", ${day} AS "day", SUM(x."sign" * l."qty" ${p.base ? sql`* l."conversion"` : none}) AS "qty", SUM(x."sign" * l."total") AS "net" ${keys.length ? Prisma.join(keys, " ") : none}
          FROM (${docRows(p.side, ctx, p.types)}) x JOIN "DocumentLine" l ON l."documentId" = x."docId" JOIN "Item" i ON i."id" = l."itemId"
            LEFT JOIN "Category" c ON c."id" = i."categoryId" LEFT JOIN "Brand" m ON m."id" = i."brandId" LEFT JOIN "Supplier" s ON s."id" = i."supplierId"
          WHERE TRUE ${between(v, "item", sql`i."code"`)} ${between(v, "jns", sql`c."name"`)} ${between(v, "mrk", sql`m."name"`)} ${typeWhere(v)}
            ${p.side === SELL ? between(v, "supp", sql`s."code"`) : none} ${by.includes("sales") ? sql`AND x."salesId" IS NOT NULL` : none}
          GROUP BY 1, 2, 3 ${by.length ? sql`, ${Prisma.join(by.flatMap((b) => [BY[b].id, BY[b].code, BY[b].name]))}` : none}
        ) g JOIN "Item" i ON i."id" = g."itemId" LEFT JOIN "Category" c ON c."id" = i."categoryId" LEFT JOIN "Brand" m ON m."id" = i."brandId"
        WHERE g."qty" <> 0 OR g."net" <> 0`;
    },
  });
}

// ---------- PEMBELIAN ----------

const receivedFilter = (s: Side): Filter => ({ ...stateFilter(s), label: "Diterima", all: "Semua Data" }) as Filter;
export const userFilter = (types: DocType[]): Filter => ({ ...creatorFilter(types), label: "User" }) as Filter;
const buyFilters = (types: DocType[]) => [numberRange, supplierRange, warehouseFilter, userFilter(types)];
const ORDER_BUY = {
  side: BUY,
  types: ["PURCHASE_ORDER"] as DocType[],
  filters: [numberRange, supplierRange, warehouseFilter, receivedFilter(BUY), userFilter(["PURCHASE_ORDER"])],
};
const FAKTUR_BUY = { side: BUY, types: ["PURCHASE"] as DocType[], filters: buyFilters(["PURCHASE"]) };
const RETUR_BUY = { side: BUY, types: ["PURCHASE_RETURN"] as DocType[], filters: buyFilters(["PURCHASE_RETURN"]) };
const ITEM_BUY = {
  side: BUY,
  types: ["PURCHASE"] as DocType[],
  filters: [itemRange, supplierRange, categoryRange, warehouseFilter, typeFilter()],
};

export const PURCHASE_MENUS: ReportMenu[] = [
  {
    title: "Laporan Pesanan Pembelian",
    kinds: [
      recap({
        ...ORDER_BUY,
        slug: "pesanan-rekap",
        kind: "Rekap",
        title: "Laporan Pesanan Pembelian Rekap",
        description: "Satu baris per pesanan, dengan jumlah yang sudah diterima.",
      }),
      detail({
        ...ORDER_BUY,
        slug: "pesanan-detail",
        kind: "Detail",
        title: "Laporan Pesanan Pembelian Detail",
        description: "Barang tiap pesanan beserta jumlah yang sudah diterima.",
      }),
    ],
  },
  {
    title: "Laporan Pembelian",
    kinds: [
      recap({
        ...FAKTUR_BUY,
        slug: "pembelian-rekap",
        kind: "Rekap",
        title: "Laporan Pembelian Rekap",
        description: "Satu baris per faktur pembelian.",
      }),
      detail({
        ...FAKTUR_BUY,
        slug: "pembelian-detail",
        kind: "Detail",
        title: "Laporan Pembelian Detail",
        description: "Barang tiap faktur pembelian.",
      }),
      daily(BUY, {
        slug: "pembelian-harian",
        kind: "Harian",
        title: "Laporan Pembelian Harian",
        description: "Jumlah faktur dan nilainya per hari.",
        filters: FAKTUR_BUY.filters,
      }),
    ],
  },
  {
    title: "Laporan Retur Pembelian",
    kinds: [
      recap({
        ...RETUR_BUY,
        slug: "retur-rekap",
        kind: "Rekap",
        title: "Laporan Retur Pembelian Rekap",
        description: "Satu baris per retur pembelian.",
      }),
      detail({
        ...RETUR_BUY,
        slug: "retur-detail",
        kind: "Detail",
        title: "Laporan Retur Pembelian Detail",
        description: "Barang tiap retur pembelian.",
      }),
    ],
  },
  {
    title: "Laporan Pembelian Per Item",
    kinds: [
      perItem({ ...ITEM_BUY, slug: "item", kind: "Pembelian Per Item", title: "Daftar Pembelian Per Item" }),
      perItem({
        ...ITEM_BUY,
        slug: "item-per-jenis",
        kind: "Pembelian Per Item Per Jenis",
        title: "Daftar Pembelian Per Item Per Jenis",
        by: ["jenis"],
      }),
      perItem({
        ...ITEM_BUY,
        slug: "item-per-supplier",
        kind: "Pembelian Per Item Per Supplier",
        title: "Daftar Pembelian Per Item Per Supplier",
        by: ["pihak"],
      }),
    ],
  },
];

// ---------- PENJUALAN ----------

const ORDER_SELL = {
  side: SELL,
  types: ["SALES_ORDER"] as DocType[],
  filters: [
    numberRange,
    customerRange,
    ...salesRanges.slice(0, 1).map((f) => ({ ...f, label: "Sales" })),
    warehouseFilter,
    receivedFilter(SELL),
    userFilter(["SALES_ORDER"]),
    itemRange,
    deliveryRange,
    noteFilter,
  ],
};
const SALE = {
  side: SELL,
  types: SELL.invoices,
  clock: true,
  filters: [
    numberRange,
    customerRange,
    ...salesRanges,
    warehouseFilter,
    userFilter(SELL.invoices),
    moduleFilter,
    taxedFilter,
  ],
};
const { side: _side, types: _types, ...SALE_MONEY } = SALE;
void _side;
void _types;
const RETUR_SELL = {
  side: SELL,
  types: ["SALES_RETURN"] as DocType[],
  filters: [numberRange, customerRange, ...salesRanges, warehouseFilter, userFilter(["SALES_RETURN"])],
};
const ITEM_FILTERS = [
  itemRange,
  customerRange,
  salesRanges[0],
  categoryRange,
  brandRange,
  warehouseFilter,
  moduleFilter,
  typeFilter(),
];
const ITEM_SELL = { side: SELL, types: SELL.invoices, filters: ITEM_FILTERS };
const ITEM_BACK = {
  side: SELL,
  types: ["SALES_RETURN"] as DocType[],
  filters: ITEM_FILTERS.filter((f) => f !== moduleFilter),
};
const SUPPLIER_SELL = {
  side: SELL,
  types: SELL.invoices,
  by: ["supplier"] as By[],
  filters: [supplierRange, categoryRange, warehouseFilter, moduleFilter, typeFilter(["GOODS", "NON_INVENTORY"])],
};

export const SALES_DOC_MENUS: ReportMenu[] = [
  {
    title: "Laporan Pesanan Penjualan",
    kinds: [
      recap({
        ...ORDER_SELL,
        slug: "pesanan-rekap",
        kind: "Rekap",
        title: "Laporan Pesanan Penjualan Rekap",
        description: "Satu baris per pesanan, dengan jumlah yang sudah dikirim.",
      }),
      detail({
        ...ORDER_SELL,
        slug: "pesanan-detail",
        kind: "Detail",
        title: "Laporan Pesanan Penjualan Detail",
        description: "Barang tiap pesanan beserta jumlah yang sudah dikirim.",
      }),
      recap({
        ...ORDER_SELL,
        byDelivery: true,
        slug: "pesanan-rekap-kirim",
        kind: "Rekap Urut Tgl Kirim",
        title: "Laporan Pesanan Penjualan Rekap Urut Tgl Kirim",
        description: "Pesanan menurut tanggal kirim yang diminta.",
      }),
      detail({
        ...ORDER_SELL,
        byDelivery: true,
        slug: "pesanan-detail-kirim",
        kind: "Detail Urut Tgl Kirim",
        title: "Laporan Pesanan Penjualan Detail Urut Tgl Kirim",
        description: "Barang tiap pesanan menurut tanggal kirim yang diminta.",
      }),
    ],
  },
  {
    title: "Laporan Penjualan",
    kinds: [
      recap({
        ...SALE,
        slug: "penjualan-rekap",
        kind: "Rekap",
        title: "Laporan Penjualan Rekap",
        description: "Satu baris per nota kasir dan faktur.",
      }),
      detail({
        ...SALE,
        slug: "penjualan-detail",
        kind: "Detail",
        title: "Laporan Penjualan Detail",
        description: "Barang tiap nota kasir dan faktur.",
      }),
      daily(SELL, {
        ...SALE_MONEY,
        slug: "penjualan-harian",
        kind: "Harian",
        title: "Laporan Penjualan Harian",
        description: "Jumlah nota dan cara bayarnya per hari.",
      }),
      salesBy("pelanggan", true, {
        ...SALE_MONEY,
        slug: "jual-pelanggan-detail",
        kind: "Per Pelanggan Detail",
        title: "Laporan Jual Per Pelanggan Detail",
        description: "Nota tiap pelanggan.",
      }),
      salesBy("pelanggan", false, {
        ...SALE_MONEY,
        slug: "jual-pelanggan-rekap",
        kind: "Per Pelanggan Rekap",
        title: "Laporan Jual Per Pelanggan Rekap",
        description: "Jumlah penjualan tiap pelanggan.",
      }),
      salesBy("sales", true, {
        ...SALE_MONEY,
        slug: "jual-sales-detail",
        kind: "Per Sales Detail",
        title: "Laporan Jual Per Sales 1 Detail",
        description: "Nota tiap sales.",
      }),
      salesBy("sales", false, {
        ...SALE_MONEY,
        slug: "jual-sales-rekap",
        kind: "Per Sales Rekap",
        title: "Laporan Jual Per Sales 1 Rekap",
        description: "Jumlah penjualan tiap sales.",
      }),
      salesByParty({
        ...SALE_MONEY,
        slug: "jual-sales-pelanggan",
        kind: "Per Sales Per Pelanggan",
        title: "Laporan Jual Per Sales Per Pelanggan",
        description: "Nota tiap sales, diurutkan menurut pelanggan.",
      }),
    ],
  },
  {
    title: "Laporan Retur Penjualan",
    kinds: [
      recap({
        ...RETUR_SELL,
        slug: "retur-rekap",
        kind: "Rekap",
        title: "Laporan Retur Penjualan Rekap",
        description: "Satu baris per retur penjualan.",
      }),
      detail({
        ...RETUR_SELL,
        slug: "retur-detail",
        kind: "Detail",
        title: "Laporan Retur Penjualan Detail",
        description: "Barang tiap retur penjualan.",
      }),
    ],
  },
  {
    title: "Laporan Penjualan Per Item",
    kinds: [
      perItem({ ...ITEM_SELL, slug: "item", kind: "Per Item", title: "Daftar Penjualan Per Item", brand: true }),
      perItem({
        ...ITEM_SELL,
        slug: "item-per-jenis",
        kind: "Per Item Per Jenis",
        title: "Daftar Penjualan Per Item Per Jenis",
        by: ["jenis"],
      }),
      perItem({
        ...ITEM_SELL,
        slug: "item-per-merek",
        kind: "Per Item Per Merek",
        title: "Daftar Penjualan Per Item Per Merek",
        by: ["merek"],
        brand: true,
      }),
      perItem({
        ...ITEM_SELL,
        slug: "item-per-pelanggan",
        kind: "Per Item Per Pelanggan",
        title: "Daftar Penjualan Per Item Per Pelanggan",
        by: ["pihak"],
      }),
      perItem({
        ...ITEM_SELL,
        slug: "item-per-hari",
        kind: "Per Item Per Hari",
        title: "Daftar Penjualan Per Item Per Hari",
        daily: true,
        brand: true,
      }),
      perItem({
        ...ITEM_SELL,
        slug: "item-per-sales",
        kind: "Per Item Per Sales",
        title: "Daftar Penjualan Per Item Per Sales",
        by: ["sales"],
      }),
      perItem({
        ...ITEM_SELL,
        slug: "item-per-sales-supplier",
        kind: "Per Item Per Sales Per Supplier",
        title: "Daftar Penjualan Per Item Per Sales Per Supplier",
        by: ["sales", "supplier"],
      }),
      perItem({
        ...ITEM_SELL,
        slug: "item-per-sales-pelanggan",
        kind: "Per Item Per Sales Per Pelanggan",
        title: "Daftar Penjualan Per Item Per Sales Per Pelanggan",
        by: ["sales", "pihak"],
      }),
    ],
  },
  {
    title: "Laporan Retur Jual Per Item",
    kinds: [
      perItem({ ...ITEM_BACK, slug: "retur-item", kind: "Per Item", title: "Daftar Retur Jual Per Item" }),
      perItem({
        ...ITEM_BACK,
        slug: "retur-item-per-jenis",
        kind: "Per Item Per Jenis",
        title: "Daftar Retur Jual Per Item Per Jenis",
        by: ["jenis"],
      }),
      perItem({
        ...ITEM_BACK,
        slug: "retur-item-per-pelanggan",
        kind: "Per Item Per Pelanggan",
        title: "Daftar Retur Jual Per Item Per Pelanggan",
        by: ["pihak"],
      }),
      perItem({
        ...ITEM_BACK,
        slug: "retur-item-per-sales",
        kind: "Per Item Per Sales",
        title: "Daftar Retur Jual Per Item Per Sales",
        by: ["sales"],
      }),
    ],
  },
  {
    title: "Laporan Penjualan Per Supplier",
    kinds: [
      perItem({
        ...SUPPLIER_SELL,
        slug: "item-per-supplier",
        kind: "Per Supplier",
        title: "Daftar Penjualan Per Supplier",
      }),
      perItem({
        ...SUPPLIER_SELL,
        slug: "item-per-supplier-global",
        kind: "Per Supplier Global",
        title: "Daftar Penjualan Per Supplier Global",
        base: true,
        flat: true,
      }),
    ],
  },
];
