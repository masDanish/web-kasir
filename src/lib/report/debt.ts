// Laporan hutang dan piutang yang beredar, dihitung mundur ke tanggal yang dipilih (bukan keadaan sekarang).
// Yang dihitung hanya kejadian sampai akhir hari itu, jadi jumlahnya sama dengan saldo akun hutang atau piutang di hari yang sama.
import { Prisma } from "../../generated/prisma/client";
import { METHOD_LABEL } from "../pos/shift";
import { between, branchTable, localText } from "./context";
import {
  BUY,
  contains,
  DEPOSIT,
  docMoney,
  docRow,
  EXTRA,
  numberFilter,
  partyFilter,
  NONE,
  regionFilter,
  regionWhere,
  salespersonFilter,
  SELL,
  type Side,
} from "./documents";
import { methodLabel, PAID_AT } from "./sales-money";
import { sqlReport, type SqlColumn } from "./sql-report";
import type { Db, Filter, Option, ReportCtx, ReportDef, Row } from "./types";

const sql = Prisma.sql;
const none = Prisma.empty;
type Sql = Prisma.Sql;

/** Kedua sisi memakai rumus yang sama; isinya sama dengan payableFrom di lib/purchase/purchase-invoice.ts. */
export type Debt = {
  side: Side;
  slug: "hutang" | "piutang";
  types: string[];
  settle: { path: string; permission: string };
};
export const PAYABLE: Debt = {
  side: BUY,
  slug: "hutang",
  types: ["PURCHASE", "OPENING_PAYABLE"],
  settle: { path: "/pembelian/pembayaran", permission: "bayarhutang.view" },
};
export const RECEIVABLE: Debt = {
  side: SELL,
  slug: "piutang",
  types: ["SALE", "OPENING_RECEIVABLE"],
  settle: { path: "/penjualan/pembayaran", permission: "bayarpiutang.view" },
};

/**
 * Pihak: bila isiannya persis sebuah kode, hanya pihak itu (dipakai tautan antarlaporan, supaya "S1" tidak ikut membawa "S10").
 * Selain itu dicari di kode dan nama.
 */
const partyWhere = (s: Side, v: string, all: Record<string, string> = {}): Sql =>
  sql`${between(all, s === BUY ? "supp" : "pel", sql`p."code"`)} ${partyText(s, v)}`;
const partyText = (s: Side, v: string): Sql =>
  v
    ? sql`${contains(v, sql`p."code"`, sql`p."name"`)}
        AND (p."code" = ${v} OR NOT EXISTS (SELECT 1 FROM ${s.partySql.table} q WHERE q."code" = ${v}))`
    : none;

/** Sales pertama di faktur, seperti laporan piutang per sales di iPOS. */
const FIRST_SALES = sql`(SELECT ds."salespersonId" FROM "DocumentSales" ds WHERE ds."documentId" = d."id" ORDER BY ds."position" LIMIT 1)`;
const salesWhere = (v: string | undefined) =>
  v === NONE ? sql`AND ${FIRST_SALES} IS NULL` : v ? sql`AND ${FIRST_SALES} = ${Number(v)}` : none;
/** Rentang kode Sales 1. */
const firstSalesRange = (v: Record<string, string>) =>
  v.sales1_1 || v.sales1_2
    ? sql`AND EXISTS (SELECT 1 FROM "Salesperson" sp WHERE sp."id" = ${FIRST_SALES} ${between(v, "sales1_", sql`sp."code"`)})`
    : none;
const firstSalesFilter: Filter = {
  type: "select",
  name: "sales",
  label: "Sales pertama",
  all: "Semua sales",
  options: async (db, branches) => [
    { value: NONE, label: "Tanpa sales" },
    ...(await (salespersonFilter as { options: (d: Db, b: typeof branches) => Promise<Option[]> }).options(
      db,
      branches,
    )),
  ],
};

/** Tagihan yang belum lunas (atau menurut `only`) pada akhir hari ctx.to menurut zona waktu cabangnya. */
export function openBillsAt(d: Debt, ctx: ReportCtx, only: Sql = sql`x."left" <> 0`): Sql {
  const { values: v } = ctx;
  const s = d.side;
  const local = (c: Sql) => sql`(${c} AT TIME ZONE 'UTC' AT TIME ZONE b."tz")::date`;
  return sql`
    SELECT x.*, x."total" - x."left" AS "settled", GREATEST(x."days", 0) AS "late" FROM (
      SELECT d."id"::text AS "id", d."id" AS "docId", d."branchId", d."type", 1 AS "sign", d."date" AS "at", d."dueDate" AS "due", b."name" AS "branch",
        d."number", d."externalNo", ${localText(sql`d."date"`)} AS "day", ${localText(sql`d."dueDate"`)} AS "dueDay",
        d."total" - ${docMoney(s.forward)} - ${DEPOSIT} AS "credit", p."id" AS "partyId", p."code", p."name" AS "party", ${s === SELL ? sql`p."regionId", ${FIRST_SALES}` : sql`NULL::int AS "regionId", NULL::int`} AS "salesId", d."date" >= b."from" AS "now", d."total", ${ctx.to}::date - ${local(sql`d."dueDate"`)} AS "days",
        d."total"
          - COALESCE((SELECT SUM(CASE WHEN y."direction" = ${s.forward}::"PayDirection" THEN a."amount" + a."discount" ELSE -a."amount" - a."discount" END)
              FROM "PaymentAllocation" a JOIN "Payment" y ON y."id" = a."paymentId" WHERE a."documentId" = d."id" AND ${PAID_AT} < b."until"), 0)
          - COALESCE((SELECT SUM(u."amount") FROM "DepositUsage" u WHERE u."invoiceDocumentId" = d."id"), 0)
          - COALESCE((SELECT SUM(o."amount") FROM "ReturnOffset" o JOIN "Document" r ON r."id" = o."returnDocumentId"
              WHERE o."targetDocumentId" = d."id" AND r."status" <> 'DRAFT' AND r."date" < b."until" AND (r."voidedAt" IS NULL OR r."voidedAt" >= b."until")), 0)
          AS "left"
      FROM ${branchTable(ctx)} JOIN "Document" d ON d."branchId" = b."id" JOIN ${s.partySql.table} p ON p."id" = ${s.partySql.id}
      WHERE d."type" = ANY(${d.types}::"DocType"[]) AND d."status" <> 'DRAFT' AND d."date" < b."until"
        AND (d."voidedAt" IS NULL OR d."voidedAt" >= b."until")
        ${contains(v.nomor ?? "", sql`d."number"`, sql`d."externalNo"`)} ${between(v, "no", sql`d."number"`)} ${partyWhere(s, v.pihak, v)}
        ${s === SELL ? sql`${regionWhere(v.wilayah)} ${salesWhere(v.sales)} ${firstSalesRange(v)}` : none}
    ) x WHERE ${only}
      ${v.tempo === "lewat" ? sql`AND x."days" > 0` : v.tempo === "belum" ? sql`AND COALESCE(x."days", 0) <= 0` : none}`;
}

// ---------- MUTASI ----------

/**
 * Semua kejadian yang mengubah hutang atau piutang sampai akhir periode, satu baris per faktur per kejadian:
 * "bill" faktur baru, "paid" uang, "cut" potongan, "back" retur; pembatalan bertanda minus. "now" = terjadi di dalam periode.
 * Faktur hanya dihitung sebesar bagian yang dihutang (tanpa yang langsung dibayar atau dipotong DP), sama dengan jurnalnya.
 */
export function debtEvents(d: Debt, ctx: ReportCtx): Sql {
  const s = d.side;
  const twice = (doc: Sql) =>
    sql`CROSS JOIN LATERAL (VALUES (1, ${doc}."date"), (-1, ${doc}."voidedAt")) AS e("sign", "at")`;
  const from = (doc: Sql) => sql`
    JOIN ${s.partySql.table} p ON p."id" = ${s.partySql.id}
    WHERE d."type" = ANY(${d.types}::"DocType"[]) AND ${doc}."status" <> 'DRAFT' AND e."at" < b."until" ${partyWhere(s, ctx.values.pihak, ctx.values)}`;
  const common = sql`p."id" AS "partyId", p."code", p."name" AS "party", b."name" AS "branch", d."branchId", e."at", e."at" >= b."from" AS "now",
    ${localText(sql`e."at"`)} AS "day", d."id" AS "billId", COALESCE(d."externalNo", d."number") AS "bill_no", e."sign"`;
  return sql`
    SELECT * FROM (
      SELECT 'F' || d."id" || ':' || e."sign" AS "id", ${common}, 1 AS "ord", d."id" AS "docId", d."type", NULL::int AS "settlementId", d."number",
        CASE WHEN e."sign" = -1 THEN 'Batal faktur' WHEN starts_with(d."type"::text, 'OPENING') THEN 'Faktur lama' ELSE 'Faktur' END AS "kind",
        CASE WHEN e."sign" = -1 THEN d."voidReason" ELSE d."note" END AS "note",
        e."sign" * (d."total" - ${docMoney(s.forward)} - ${DEPOSIT}) AS "bill", 0::numeric AS "paid", 0::numeric AS "cut", 0::numeric AS "back"
      FROM ${branchTable(ctx)} JOIN "Document" d ON d."branchId" = b."id" ${twice(sql`d`)} ${from(sql`d`)}
      UNION ALL
      SELECT 'R' || r."id" || ':' || d."id" || ':' || e."sign", ${common}, 3, r."id", r."type", NULL, r."number",
        CASE WHEN e."sign" = -1 THEN 'Batal retur' ELSE 'Retur' END, CASE WHEN e."sign" = -1 THEN r."voidReason" ELSE r."note" END,
        0, 0, 0, e."sign" * o."amount"
      FROM ${branchTable(ctx)} JOIN "Document" r ON r."branchId" = b."id" AND r."type" = ${s.back}::"DocType"
        JOIN "ReturnOffset" o ON o."returnDocumentId" = r."id" JOIN "Document" d ON d."id" = o."targetDocumentId" ${twice(sql`r`)} ${from(sql`r`)}
      UNION ALL
      SELECT 'P' || y."id" || ':' || d."id", ${common}, 2, d."id", d."type", COALESCE(y."reversesId", y."id"), y."number",
        CASE WHEN e."sign" = -1 THEN 'Batal pembayaran' ELSE 'Pembayaran' END, y."note", 0, e."sign" * a."amount", e."sign" * a."discount", 0
      FROM ${branchTable(ctx)} JOIN "Payment" y ON y."branchId" = b."id"
        CROSS JOIN LATERAL (SELECT CASE WHEN y."direction" = ${s.forward}::"PayDirection" THEN 1 ELSE -1 END AS "sign", ${PAID_AT} AS "at") e
        JOIN "PaymentAllocation" a ON a."paymentId" = y."id" JOIN "Document" d ON d."id" = a."documentId" ${from(sql`d`)}
        AND NOT starts_with(y."number", d."number" || '-')
    ) x WHERE x."bill" <> 0 OR x."paid" <> 0 OR x."cut" <> 0 OR x."back" <> 0`;
}
export const CHANGE = sql`(x."bill" - x."paid" - x."cut" - x."back")`;

/** Buku bantu: satu baris saldo awal per pihak ("sign" kosong), lalu tiap kejadian dengan saldo berjalan. */
export const debtBook = (d: Debt, ctx: ReportCtx) => sql`
        WITH x AS MATERIALIZED (${debtEvents(d, ctx)}),
        o AS (
          SELECT x."partyId", x."party", x."code", COALESCE(SUM(${CHANGE}) FILTER (WHERE NOT x."now"), 0) AS "opening"
          FROM x GROUP BY x."partyId", x."party", x."code" HAVING bool_or(x."now") OR SUM(${CHANGE}) <> 0
        )
        SELECT 'O' || o."partyId" AS "id", o."partyId", 0 AS "seq", 'Saldo awal' AS "number", NULL::text AS "day", NULL::text AS "branch", o."party",
          NULL::text AS "kind", NULL::text AS "bill_no", NULL::numeric AS "plus", NULL::numeric AS "minus", o."opening", o."opening" AS "balance",
          o."code", NULL::text AS "note", NULL::int AS "docId", NULL::int AS "branchId", NULL::text AS "type", NULL::int AS "sign", NULL::int AS "settlementId"
        FROM o
        UNION ALL
        SELECT x."id", x."partyId", ROW_NUMBER() OVER w, x."number", x."day", x."branch", x."party", x."kind", x."bill_no",
          GREATEST(${CHANGE}, 0), GREATEST(-${CHANGE}, 0), NULL, o."opening" + SUM(${CHANGE}) OVER w,
          x."code", x."note", x."docId", x."branchId", x."type"::text, x."sign", x."settlementId"
        FROM x JOIN o ON o."partyId" = x."partyId" WHERE x."now"
        WINDOW w AS (PARTITION BY x."partyId" ORDER BY x."at", x."billId", x."ord", x."sign" DESC, x."id" ROWS UNBOUNDED PRECEDING)`;

/** Alamat laporan lain untuk satu pihak, dengan cabang dan tanggal yang sama. */
function partyLink(slug: string, ctx: ReportCtx, code: unknown, period: boolean) {
  const q = new URLSearchParams({
    ...(period && { dari: ctx.from }),
    sampai: ctx.to,
    cabang: ctx.branches.length > 1 ? "semua" : String(ctx.branches[0]?.id ?? ""),
    pihak: String(code),
  });
  return `/laporan/hutang-piutang/${slug}?${q}`;
}
/** Rincian pelunasan, hanya untuk cabang aktif. */
export const settleRow = (d: Debt, r: Record<string, string | number | null>, ctx: ReportCtx): Partial<Row> => ({
  href:
    Number(r.branchId) === ctx.active.id && ctx.can(d.settle.permission)
      ? `${d.settle.path}/${r.settlementId}`
      : undefined,
  tone: r.sign === "-1" ? "minus" : undefined,
});

const dueFilter: Filter = {
  type: "select",
  name: "tempo",
  label: "Jatuh tempo",
  all: "Semua",
  options: [
    { value: "lewat", label: "Sudah lewat jatuh tempo" },
    { value: "belum", label: "Belum jatuh tempo" },
  ],
};
const money = (field: string, header: string): SqlColumn => ({
  field,
  header: `${header} (Rp)`,
  kind: "money",
  sum: true,
});
export const debtNote = (d: Debt) =>
  `Posisi pada akhir hari yang dipilih: pembayaran, potongan, retur, dan pembatalan sesudah tanggal itu belum dihitung. DP yang belum dipakai di faktur tidak mengurangi ${d.slug}. BG dan cek yang belum cair masih dihitung sebagai ${d.slug}. Jurnal manual ke akun ${d.slug} tidak termasuk.`;

export const noteEvents = (d: Debt) =>
  `Faktur dihitung sebesar bagian yang dihutang saat diposting, tanpa yang langsung dibayar atau dipotong DP. Pembatalan mengurangi kolomnya di tanggal batal. BG dan cek dihitung pada tanggal cairnya. Jurnal manual ke akun ${d.slug} tidak termasuk.`;
export const payFilter = (d: Debt): Filter => ({
  type: "select",
  name: "cara",
  label: "Cara bayar",
  all: "Semua cara bayar",
  options: (
    [
      "CASH",
      "TRANSFER",
      ...(d.slug === "piutang" ? (["QRIS", "DEBIT_CARD", "CREDIT_CARD"] as const) : []),
      "GIRO",
    ] as const
  ).map((m) => ({ value: m, label: METHOD_LABEL[m] })),
});

/** Umur dalam hari sejak jatuh tempo; batas atas tiap kelompok. */
const AGES: [field: string, header: string, where: Sql][] = [
  ["a0", "Belum jatuh tempo", sql`COALESCE(x."days", 0) <= 0`],
  ["a1", "1-30 hari", sql`x."days" BETWEEN 1 AND 30`],
  ["a2", "31-60 hari", sql`x."days" BETWEEN 31 AND 60`],
  ["a3", "61-90 hari", sql`x."days" BETWEEN 61 AND 90`],
  ["a4", "Lebih dari 90 hari", sql`x."days" > 90`],
];

/** Piutang beredar dikelompokkan menurut sales pertama di faktur, atau menurut wilayah pelanggan. */
function receivableBy(group: "sales" | "wilayah"): ReportDef {
  const d = RECEIVABLE;
  const sales = group === "sales";
  return sqlReport({
    slug: `piutang-per-${group}`,
    title: sales ? "Laporan Piutang per Sales" : "Laporan Piutang per Wilayah",
    description: sales
      ? "Sisa piutang menurut sales pertama di fakturnya, dengan bagian yang sudah lewat jatuh tempo."
      : "Sisa piutang menurut wilayah pelanggan, dengan bagian yang sudah lewat jatuh tempo.",
    time: "date",
    branch: true,
    unit: sales ? "sales" : "wilayah",
    filters: [partyFilter(d.side), dueFilter, sales ? regionFilter : firstSalesFilter],
    columns: [
      { field: "name", header: sales ? "Sales" : "Wilayah" },
      { field: "sub", header: sales ? "Kode" : "Sub wilayah" },
      { field: "parties", header: "Jumlah pelanggan", kind: "qty" },
      { field: "bills", header: "Jumlah faktur", kind: "qty", sum: true },
      money("ok", "Belum jatuh tempo"),
      money("over", "Lewat jatuh tempo"),
      money("left", "Total piutang"),
    ],
    note: `${debtNote(d)} ${sales ? "Faktur dengan beberapa sales dihitung untuk sales pertamanya." : "Wilayah menurut data pelanggan saat ini."} Klik namanya untuk melihat fakturnya.`,
    extra: ["key"],
    order: sql`t."key" IS NULL, t."name", t."sub" NULLS FIRST, t."id"`,
    row: (r, ctx) => ({
      href: `/laporan/hutang-piutang/piutang-beredar?${new URLSearchParams({
        ...Object.fromEntries(Object.entries(ctx.values).filter(([, v]) => v)),
        sampai: ctx.to,
        cabang: ctx.branches.length > 1 ? "semua" : String(ctx.branches[0]?.id ?? ""),
        [group]: String(r.key ?? NONE),
      })}`,
    }),
    query: (ctx) => sql`
      SELECT COALESCE(g."key", 0)::text AS "id", g.*, ${
        sales
          ? sql`COALESCE(n."name", 'Tanpa sales') AS "name", n."code" AS "sub"`
          : sql`COALESCE(u."name", n."name", 'Tanpa wilayah') AS "name", CASE WHEN u."id" IS NOT NULL THEN n."name" END AS "sub"`
      }
      FROM (
        SELECT ${sales ? sql`x."salesId"` : sql`x."regionId"`} AS "key", COUNT(DISTINCT x."partyId") AS "parties", COUNT(*) AS "bills", SUM(x."left") AS "left",
          COALESCE(SUM(x."left") FILTER (WHERE COALESCE(x."days", 0) <= 0), 0) AS "ok", COALESCE(SUM(x."left") FILTER (WHERE x."days" > 0), 0) AS "over"
        FROM (${openBillsAt(d, ctx)}) x GROUP BY 1
      ) g ${
        sales
          ? sql`LEFT JOIN "Salesperson" n ON n."id" = g."key"`
          : sql`LEFT JOIN "Region" n ON n."id" = g."key" LEFT JOIN "Region" u ON u."id" = n."parentId"`
      }`,
  });
}

function reports(d: Debt): ReportDef[] {
  const s = d.side;
  return [
    sqlReport({
      slug: `${d.slug}-beredar`,
      title: `Laporan ${s.debt} Beredar`,
      description: `Faktur ${s.party.toLowerCase()} yang belum lunas per tanggal, beserta jatuh tempo dan sisanya.`,
      time: "date",
      branch: true,
      unit: "faktur",
      filters: [partyFilter(s), numberFilter, dueFilter, ...(s === SELL ? [regionFilter, firstSalesFilter] : [])],
      columns: [
        { field: "number", header: "Nomor" },
        { field: "day", header: "Tanggal", kind: "date" },
        { field: "dueDay", header: "Jatuh tempo", kind: "date" },
        { field: "late", header: "Terlambat (hari)", kind: "qty" },
        { field: "branch", header: "Cabang", multi: true },
        { field: "party", header: s.party },
        money("total", "Total"),
        money("settled", "Sudah lunas"),
        money("left", `Sisa ${d.slug}`),
        { field: "externalNo", header: "Faktur lama" },
      ],
      note: `${debtNote(d)} Sudah lunas mencakup uang, potongan, DP terpakai, dan retur.`,
      extra: EXTRA,
      order: sql`t."due" NULLS LAST, t."docId"`,
      row: docRow(s),
      query: (ctx) => openBillsAt(d, ctx),
    }),
    sqlReport({
      slug: `${d.slug}-umur`,
      title: `Laporan Umur ${s.debt}`,
      description: `Sisa ${d.slug} tiap ${s.party.toLowerCase()} menurut lamanya lewat jatuh tempo.`,
      time: "date",
      branch: true,
      unit: s.party.toLowerCase(),
      filters: [partyFilter(s)],
      columns: [
        { field: "party", header: s.party },
        { field: "code", header: "Kode" },
        { field: "bills", header: "Jumlah faktur", kind: "qty", sum: true },
        ...AGES.map(([field, header]) => money(field, header)),
        money("left", `Total ${d.slug}`),
      ],
      note: `${debtNote(d)} Umur dihitung dari tanggal jatuh tempo. Klik nama ${s.party.toLowerCase()} untuk melihat fakturnya.`,
      order: sql`t."party", t."id"`,
      row: (r, ctx) => ({ href: partyLink(`${d.slug}-beredar`, ctx, r.code, false) }),
      query: (ctx) => sql`
        SELECT x."partyId"::text AS "id", x."party", x."code", COUNT(*) AS "bills", SUM(x."left") AS "left",
          ${Prisma.join(AGES.map(([field, , where]) => sql`COALESCE(SUM(x."left") FILTER (WHERE ${where}), 0) AS ${Prisma.raw(`"${field}"`)}`))}
        FROM (${openBillsAt(d, ctx)}) x GROUP BY x."partyId", x."party", x."code"`,
    }),
    ...(s === SELL ? [receivableBy("sales"), receivableBy("wilayah")] : []),
    sqlReport({
      slug: `${d.slug}-transaksi`,
      title: `Laporan ${s.debt} per Transaksi`,
      description: `Faktur ${s.party.toLowerCase()} menurut tanggal fakturnya, yang sudah maupun yang belum lunas.`,
      time: "period",
      branch: true,
      unit: "faktur",
      filters: [
        partyFilter(s),
        numberFilter,
        {
          type: "select",
          name: "lunas",
          label: "Status",
          options: [
            { value: "belum", label: "Belum lunas" },
            { value: "sudah", label: "Sudah lunas" },
            { value: "semua", label: "Semua" },
          ],
        },
        ...(s === SELL ? [regionFilter, firstSalesFilter] : []),
      ],
      columns: [
        { field: "number", header: "Nomor" },
        { field: "day", header: "Tanggal", kind: "date" },
        { field: "dueDay", header: "Jatuh tempo", kind: "date" },
        { field: "branch", header: "Cabang", multi: true },
        { field: "party", header: s.party },
        money("total", "Total"),
        money("settled", "Sudah lunas"),
        money("left", `Sisa ${d.slug}`),
        { field: "state", header: "Status" },
      ],
      note: `Faktur yang tanggalnya di dalam periode, dengan pelunasan sampai akhir hari terakhir periode. Faktur yang langsung lunas saat dibuat tidak ikut. BG dan cek yang belum cair masih dihitung sebagai ${d.slug}.`,
      extra: EXTRA,
      order: sql`t."at", t."docId"`,
      row: docRow(s),
      query: (ctx) => {
        const only =
          ctx.values.lunas === "sudah"
            ? sql`AND y."left" = 0`
            : ctx.values.lunas === "belum"
              ? sql`AND y."left" <> 0`
              : none;
        // yang langsung lunas: seluruhnya dibayar di faktur atau dipotong DP
        return sql`
          SELECT y.*, CASE WHEN y."left" = 0 THEN 'Lunas' ELSE 'Belum lunas' END AS "state" FROM (${openBillsAt(d, ctx, sql`x."now"`)}) y
            JOIN "Document" d ON d."id" = y."docId"
          WHERE (y."left" <> 0 OR d."total" - ${docMoney(s.forward)} - ${DEPOSIT} <> 0) ${only}`;
      },
    }),
    sqlReport({
      slug: `${d.slug}-mutasi`,
      title: `Laporan Mutasi ${s.debt}`,
      description: `Saldo awal, penambahan, pengurangan, dan saldo akhir ${d.slug} tiap ${s.party.toLowerCase()}.`,
      time: "period",
      branch: true,
      unit: s.party.toLowerCase(),
      filters: [partyFilter(s)],
      columns: [
        { field: "party", header: s.party },
        { field: "code", header: "Kode" },
        money("opening", "Saldo awal"),
        money("bill", "Faktur"),
        money("paid", "Pembayaran"),
        money("cut", "Potongan"),
        money("back", "Retur"),
        money("closing", "Saldo akhir"),
      ],
      note: `${noteEvents(d)} Klik nama ${s.party.toLowerCase()} untuk melihat buku bantunya.`,
      order: sql`t."party", t."id"`,
      row: (r, ctx) => ({ href: partyLink(`${d.slug}-buku`, ctx, r.code, true) }),
      query: (ctx) => sql`
        SELECT x."partyId"::text AS "id", x."party", x."code", COALESCE(SUM(${CHANGE}) FILTER (WHERE NOT x."now"), 0) AS "opening",
          ${Prisma.join(["bill", "paid", "cut", "back"].map((f) => sql`COALESCE(SUM(x.${Prisma.raw(`"${f}"`)}) FILTER (WHERE x."now"), 0) AS ${Prisma.raw(`"${f}"`)}`))},
          SUM(${CHANGE}) AS "closing"
        FROM (${debtEvents(d, ctx)}) x GROUP BY x."partyId", x."party", x."code"
        HAVING bool_or(x."now") OR SUM(${CHANGE}) <> 0`,
    }),
    sqlReport({
      slug: `${d.slug}-buku`,
      title: `Buku Bantu ${s.debt}`,
      description: `Setiap kejadian yang mengubah ${d.slug} tiap ${s.party.toLowerCase()}, dengan saldo berjalan.`,
      time: "period",
      branch: true,
      filters: [partyFilter(s)],
      columns: [
        { field: "number", header: "Nomor" },
        { field: "day", header: "Tanggal", kind: "date" },
        { field: "branch", header: "Cabang", multi: true },
        { field: "party", header: s.party },
        { field: "kind", header: "Jenis" },
        { field: "bill_no", header: "Faktur" },
        money("plus", "Bertambah"),
        money("minus", "Berkurang"),
        {
          field: "balance",
          header: "Saldo (Rp)",
          kind: "money",
          total: sql`COALESCE(SUM(t."opening"), 0) + COALESCE(SUM(t."plus"), 0) - COALESCE(SUM(t."minus"), 0)`,
        },
        { field: "note", header: "Keterangan" },
      ],
      note: `${noteEvents(d)} Pembayaran sudah termasuk potongannya. Pembayaran untuk beberapa faktur ditulis satu baris per faktur. Total saldo adalah saldo akhir semua ${s.party.toLowerCase()}.`,
      extra: [...EXTRA, "settlementId"],
      order: sql`t."party", t."partyId", t."seq"`,
      row: (r, ctx) => (r.sign === null ? { tone: "head" } : r.settlementId ? settleRow(d, r, ctx) : docRow(s)(r, ctx)),
      query: (ctx) => debtBook(d, ctx),
    }),
    sqlReport({
      slug: `${d.slug}-pembayaran`,
      title: `Laporan Pembayaran ${s.debt}`,
      description: `Pelunasan ${d.slug} menurut tanggal bayarnya, dengan cara bayar dan potongannya.`,
      time: "period",
      branch: true,
      unit: "pembayaran",
      filters: [partyFilter(s), numberFilter, payFilter(d)],
      columns: [
        { field: "number", header: "Nomor" },
        { field: "day", header: "Tanggal", kind: "date" },
        { field: "branch", header: "Cabang", multi: true },
        { field: "party", header: s.party },
        { field: "bills", header: "Faktur" },
        { field: "method", header: "Cara bayar" },
        { field: "bank", header: "Bank" },
        money("amount", "Uang"),
        money("cut", "Potongan"),
        money("total", `${s.debt} lunas`),
        { field: "reference", header: "Referensi" },
        { field: "note", header: "Keterangan" },
      ],
      note: `Menurut tanggal pembayarannya, BG dan cek menurut tanggal cairnya; pembatalan menjadi baris minus di tanggal batalnya. Yang dibayar langsung saat faktur dibuat dan DP tidak termasuk, adanya di Laporan ${d.slug === "hutang" ? "Pembelian" : "Penjualan"}.`,
      extra: [...EXTRA, "settlementId"],
      order: sql`t."at", t."docId"`,
      row: (r, ctx) => settleRow(d, r, ctx),
      query: ({ values: v, ...ctx }) => sql`
        SELECT y."id"::text AS "id", y."id" AS "docId", y."branchId", 'PAYMENT' AS "type", e."sign", ${PAID_AT} AS "at", COALESCE(y."reversesId", y."id") AS "settlementId",
          y."number", ${localText(PAID_AT)} AS "day", b."name" AS "branch", p."name" AS "party", ${methodLabel} AS "method", k."name" AS "bank",
          f."first" || CASE WHEN f."n" > 1 THEN ' dan ' || (f."n" - 1) || ' faktur lain' ELSE '' END AS "bills",
          e."sign" * f."amount" AS "amount", e."sign" * f."cut" AS "cut", e."sign" * (f."amount" + f."cut") AS "total", y."reference",
          CASE WHEN y."reversesId" IS NULL THEN y."note" ELSE 'Batal: ' || COALESCE(y."note", '-') END AS "note"
        FROM ${branchTable(ctx)} JOIN "Payment" y ON y."branchId" = b."id" AND ${PAID_AT} >= b."from" AND ${PAID_AT} < b."until"
          CROSS JOIN LATERAL (SELECT CASE WHEN y."direction" = ${s.forward}::"PayDirection" THEN 1 ELSE -1 END AS "sign") e
          CROSS JOIN LATERAL (
            SELECT COUNT(*) AS "n", SUM(a."amount") AS "amount", SUM(a."discount") AS "cut", (array_agg(d."number" ORDER BY d."id"))[1] AS "first",
              string_agg(d."number" || ' ' || COALESCE(d."externalNo", ''), ' ') AS "all", MIN(${s.partySql.id}) AS "partyId"
            FROM "PaymentAllocation" a JOIN "Document" d ON d."id" = a."documentId"
            WHERE a."paymentId" = y."id" AND d."type" = ANY(${d.types}::"DocType"[]) AND NOT starts_with(y."number", d."number" || '-')
          ) f
          JOIN ${s.partySql.table} p ON p."id" = f."partyId" LEFT JOIN "Bank" k ON k."id" = y."bankId"
        WHERE f."n" > 0 ${contains(v.nomor, sql`y."number"`, sql`f."all"`, sql`y."reference"`)} ${partyWhere(s, v.pihak)}
          ${v.cara ? sql`AND y."method" = ${v.cara}::"PayMethod"` : none}`,
    }),
  ];
}

export const DEBT_REPORTS: ReportDef[] = [...reports(PAYABLE), ...reports(RECEIVABLE)];
