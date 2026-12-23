// Menu Laporan > Hutang dan Piutang di iPOS. Sumbernya sama dengan laporan lama (debt.ts), jadi jumlahnya sama dengan buku besar.
import { Prisma } from "../../generated/prisma/client";
import { between, branchTable, localText } from "./context";
import {
  CHANGE,
  type Debt,
  debtBook,
  debtEvents,
  debtNote,
  noteEvents,
  openBillsAt,
  PAYABLE,
  payFilter,
  RECEIVABLE,
  settleRow,
} from "./debt";
import { BUY, docRow, EXTRA, regionFilter, regionWhere } from "./documents";
import { area } from "./ipos-sales";
import { BRANCH, col, customerRange, numberRange, salesRanges, salesWhere, sum, supplierRange } from "./parts";
import { methodLabel, PAID_AT } from "./sales-money";
import { sqlReport, type SqlColumn } from "./sql-report";
import type { Filter, ReportDef, ReportMenu } from "./types";

const sql = Prisma.sql;
const none = Prisma.empty;
type Sql = Prisma.Sql;

const isBuy = (d: Debt) => d.side === BUY;
const partyRange = (d: Debt) => (isBuy(d) ? supplierRange : customerRange);
/** Tambahan saringan piutang: Sales 1 dan wilayah. */
const only = (d: Debt): Filter[] => (isBuy(d) ? [] : [salesRanges[0], regionFilter]);
const OVERDUE = sql`x."left" <> 0 AND x."days" > 0`;
const BILL: SqlColumn[] = [
  col("number", "No Transaksi"),
  col("day", "Tanggal", "date"),
  col("dueDay", "Tanggal JT", "date"),
  BRANCH,
];
const LEFT: SqlColumn[] = [
  sum("credit", "Nilai Kredit"),
  sum("left", "Sisa Kredit"),
  col("days", "Umur dari JT", "qty"),
];
const NOTE_AGE = "Umur dari JT dihitung dalam hari; minus berarti belum jatuh tempo.";

function open(d: Debt, overdue: boolean): ReportDef {
  const label = overdue ? `${d.side.debt} Sudah Jatuh Tempo` : `${d.side.debt} Beredar`;
  return sqlReport({
    slug: `${d.slug}-${overdue ? "jatuh-tempo" : "daftar"}`,
    kind: label,
    title: `Laporan ${label}`,
    description: `Faktur yang ${overdue ? "sudah lewat jatuh tempo" : "belum lunas"} per ${d.side.party.toLowerCase()}.`,
    time: "date",
    branch: true,
    unit: "faktur",
    filters: [partyRange(d), ...only(d)],
    columns: [...BILL, ...LEFT],
    groups: [{ key: "partyId", head: (r) => `${d.side.party}: ${r.code} ${r.party}` }],
    note: `${debtNote(d)} ${NOTE_AGE}`,
    extra: [...EXTRA, "partyId", "code", "party"],
    order: sql`t."code", t."partyId", t."due" NULLS LAST, t."docId"`,
    row: docRow(d.side),
    query: (ctx) => openBillsAt(d, ctx, overdue ? OVERDUE : undefined),
  });
}

const AGES: [string, string, Sql][] = [
  ["a0", "Belum Jt", sql`COALESCE(x."days", 0) <= 0`],
  ["a1", "1 - 30", sql`x."days" BETWEEN 1 AND 30`],
  ["a2", "31 - 60", sql`x."days" BETWEEN 31 AND 60`],
  ["a3", "61 - 90", sql`x."days" BETWEEN 61 AND 90`],
  ["a4", "91 - 120", sql`x."days" BETWEEN 91 AND 120`],
  ["a5", "> 120", sql`x."days" > 120`],
];
const ages = (d: Debt) =>
  sqlReport({
    slug: `${d.slug}-umur-rekap`,
    title: `Laporan Umur ${d.side.debt}`,
    description: `Sisa ${d.slug} tiap ${d.side.party.toLowerCase()} menurut lamanya lewat jatuh tempo.`,
    time: "date",
    branch: true,
    unit: d.side.party.toLowerCase(),
    filters: [partyRange(d), ...only(d)],
    columns: [
      col("code", "Kode"),
      col("party", "Nama"),
      sum("left", "Nilai Kredit"),
      ...AGES.map(([field, header]) => sum(field, header)),
    ],
    note: `${debtNote(d)} Nilai Kredit adalah sisa yang belum dibayar.`,
    order: sql`t."code", t."id"`,
    query: (ctx) => sql`
      SELECT x."partyId"::text AS "id", x."party", x."code", SUM(x."left") AS "left",
        ${Prisma.join(AGES.map(([f, , w]) => sql`COALESCE(SUM(x."left") FILTER (WHERE ${w}), 0) AS ${Prisma.raw(`"${f}"`)}`))}
      FROM (${openBillsAt(d, ctx)}) x GROUP BY x."partyId", x."party", x."code"`,
  });

/** Hutang bertambah di kredit, piutang bertambah di debet. */
const debitCredit = (d: Debt) => (isBuy(d) ? { plus: "Kredit", minus: "Debet" } : { plus: "Debet", minus: "Kredit" });
const sides = (d: Debt) => {
  const n = debitCredit(d);
  const list = [sum("plus", n.plus), sum("minus", n.minus)];
  return isBuy(d) ? list.reverse() : list;
};
const book = (d: Debt) =>
  sqlReport({
    slug: `${d.slug}-buku-bantu`,
    title: `Buku Bantu ${d.side.debt}`,
    description: `Kejadian yang mengubah ${d.slug} tiap ${d.side.party.toLowerCase()} dengan saldo berjalan.`,
    time: "period",
    branch: true,
    filters: [partyRange(d)],
    columns: [
      col("number", "No Transaksi"),
      col("day", "Tanggal", "date"),
      BRANCH,
      {
        field: "note",
        header: "Keterangan",
        text: (r) => [r.kind, r.bill_no !== r.number && r.bill_no, r.note].filter(Boolean).join(", ") || null,
      },
      ...sides(d),
      col("balance", "Saldo", "money"),
    ],
    groups: [{ key: "partyId", head: (r) => `${d.side.party}: ${r.code} ${r.party}`, foot: "Total" }],
    note: noteEvents(d),
    extra: [...EXTRA, "settlementId", "partyId", "code", "party", "kind", "bill_no"],
    order: sql`t."code", t."partyId", t."seq"`,
    row: (r, ctx) => (r.sign === null ? {} : r.settlementId ? settleRow(d, r, ctx) : docRow(d.side)(r, ctx)),
    query: (ctx) => debtBook(d, ctx),
  });
const mutation = (d: Debt) =>
  sqlReport({
    slug: `${d.slug}-mutasi-saldo`,
    title: `Laporan Mutasi ${d.side.debt}`,
    description: `Saldo awal, debet, kredit, dan saldo akhir tiap ${d.side.party.toLowerCase()}.`,
    time: "period",
    branch: true,
    unit: d.side.party.toLowerCase(),
    filters: [partyRange(d)],
    columns: [col("code", "Kode"), col("party", "Nama"), sum("opening", "Awal"), ...sides(d), sum("closing", "Akhir")],
    note: noteEvents(d),
    order: sql`t."code", t."id"`,
    query: (ctx) => sql`
      SELECT x."partyId"::text AS "id", x."party", x."code", COALESCE(SUM(${CHANGE}) FILTER (WHERE NOT x."now"), 0) AS "opening",
        COALESCE(SUM(GREATEST(${CHANGE}, 0)) FILTER (WHERE x."now"), 0) AS "plus", COALESCE(SUM(GREATEST(-${CHANGE}, 0)) FILTER (WHERE x."now"), 0) AS "minus", SUM(${CHANGE}) AS "closing"
      FROM (${debtEvents(d, ctx)}) x GROUP BY x."partyId", x."party", x."code" HAVING bool_or(x."now") OR SUM(${CHANGE}) <> 0`,
  });

/** Tiap faktur diikuti pembayaran dan returnya; nilai kredit hanya di baris pertama supaya jumlahnya benar. */
const perBill = (d: Debt) =>
  sqlReport({
    slug: `${d.slug}-per-transaksi`,
    title: `Laporan ${d.side.debt} Per Transaksi`,
    description: "Faktur di dalam periode beserta setiap pembayaran dan returnya.",
    time: "period",
    branch: true,
    filters: [
      numberRange,
      partyRange(d),
      ...only(d),
      {
        type: "select",
        name: "lunas",
        label: "Status",
        all: "Semua",
        options: [
          { value: "belum", label: "Belum lunas" },
          { value: "sudah", label: "Sudah lunas" },
        ],
      },
    ],
    columns: [
      ...BILL,
      sum("credit", "Nilai Kredit"),
      col("payDay", "Tgl Trs", "date"),
      col("kind", "Tipe"),
      sum("paid", "Bayar/Retur"),
      col("left", "Sisa", "money"),
    ],
    groups: [{ key: "partyId", head: (r) => `${d.side.party}: ${r.code} ${r.party}` }],
    note: `Faktur yang tanggalnya di dalam periode, dengan pembayaran sampai hari terakhir periode. Faktur yang langsung lunas saat dibuat tidak ikut. Bayar sudah termasuk potongannya. BG dan cek dihitung pada tanggal cairnya.`,
    extra: [...EXTRA, "partyId", "code", "party"],
    order: sql`t."code", t."partyId", t."at", t."docId", t."seq"`,
    row: docRow(d.side),
    query: (ctx) => sql`
      WITH e AS MATERIALIZED (SELECT x.*, x."paid" + x."cut" + x."back" AS "gone" FROM (${debtEvents(d, ctx)}) x WHERE x."ord" <> 1)
      SELECT z."docId" || ':' || z."seq" AS "id", z.*, CASE WHEN z."seq" = 1 THEN z."owed" END AS "credit" FROM (
        SELECT y."docId", y."branchId", y."type", 1 AS "sign", y."at", y."branch", y."partyId", y."code", y."party", y."number", y."day", y."dueDay", y."credit" AS "owed",
          ROW_NUMBER() OVER w AS "seq", e."day" AS "payDay", e."kind", e."gone" AS "paid", y."credit" - COALESCE(SUM(e."gone") OVER w, 0) AS "left"
        FROM (${openBillsAt(d, ctx, sql`x."now"`)}) y LEFT JOIN e ON e."billId" = y."docId"
        WHERE y."credit" <> 0 ${ctx.values.lunas === "sudah" ? sql`AND y."left" = 0` : ctx.values.lunas === "belum" ? sql`AND y."left" <> 0` : none}
        WINDOW w AS (PARTITION BY y."docId" ORDER BY e."at", e."ord", e."sign" DESC, e."id" ROWS UNBOUNDED PRECEDING)
      ) z`,
  });

const payments = (d: Debt) => {
  const s = d.side;
  return sqlReport({
    slug: `${d.slug}-bayar`,
    title: `Laporan Pembayaran ${s.debt}`,
    description: `Faktur yang dibayar di setiap pembayaran ${d.slug}.`,
    time: "period",
    branch: true,
    unit: "pembayaran faktur",
    filters: [
      numberRange,
      partyRange(d),
      { ...payFilter(d), label: "Cara Byr" } as Filter,
      ...(isBuy(d) ? [] : [...salesRanges, regionFilter]),
    ],
    columns: [
      col("number", "No Transaksi"),
      col("day", "Tanggal", "date"),
      BRANCH,
      col("party", s.party),
      col("method", "Cara Byr"),
      col("bill", "No Transaksi Faktur"),
      ...(isBuy(d) ? [] : [col("days", "Jml. Hari", "qty")]),
      sum("cut", "Potongan"),
      sum("amount", "Jumlah Bayar"),
    ],
    note: `Menurut tanggal pembayarannya, BG dan cek menurut tanggal cairnya; pembatalan menjadi baris minus di tanggal batalnya.${isBuy(d) ? "" : " Jml. Hari dihitung dari tanggal faktur sampai tanggal bayar."}`,
    extra: [...EXTRA, "settlementId"],
    order: sql`t."at", t."docId", t."billId"`,
    row: (r, ctx) => settleRow(d, r, ctx),
    query: ({ values: v, ...ctx }) => sql`
      SELECT y."id" || ':' || d."id" AS "id", y."id" AS "docId", d."id" AS "billId", y."branchId", 'PAYMENT' AS "type", e."sign", ${PAID_AT} AS "at",
        COALESCE(y."reversesId", y."id") AS "settlementId", y."number", ${localText(PAID_AT)} AS "day", b."name" AS "branch", p."name" AS "party", ${methodLabel} AS "method",
        COALESCE(d."externalNo", d."number") AS "bill", ${localText(PAID_AT)}::date - ${localText(sql`d."date"`)}::date AS "days", e."sign" * a."discount" AS "cut", e."sign" * a."amount" AS "amount"
      FROM ${branchTable(ctx)} JOIN "Payment" y ON y."branchId" = b."id" AND ${PAID_AT} >= b."from" AND ${PAID_AT} < b."until"
        CROSS JOIN LATERAL (SELECT CASE WHEN y."direction" = ${s.forward}::"PayDirection" THEN 1 ELSE -1 END AS "sign") e
        JOIN "PaymentAllocation" a ON a."paymentId" = y."id" JOIN "Document" d ON d."id" = a."documentId" JOIN ${s.partySql.table} p ON p."id" = ${s.partySql.id}
      WHERE d."type" = ANY(${d.types}::"DocType"[]) AND NOT starts_with(y."number", d."number" || '-')
        ${between(v, "no", sql`y."number"`)} ${between(v, isBuy(d) ? "supp" : "pel", sql`p."code"`)} ${v.cara ? sql`AND y."method" = ${v.cara}::"PayMethod"` : none}
        ${isBuy(d) ? none : sql`${salesWhere(v)} ${regionWhere(v.wilayah)}`}`,
  });
};

// ---------- PIUTANG PER SALES DAN WILAYAH ----------

const bySales = (overdue: boolean) =>
  sqlReport({
    slug: overdue ? "piutang-sales-jatuh-tempo" : "piutang-sales",
    kind: overdue ? "Per Sales Sudah Jatuh Tempo" : "Per Sales",
    title: `Laporan Piutang Per Sales${overdue ? " Sudah Jatuh Tempo" : ""}`,
    description: "Faktur yang belum lunas menurut Sales 1.",
    time: "date",
    branch: true,
    unit: "faktur",
    filters: [customerRange, salesRanges[0], regionFilter],
    columns: [col("party", "Pelanggan"), ...BILL, ...LEFT],
    groups: [
      { key: "groupId", head: (r) => `Sales: ${[r.salesCode, r.sales ?? "Tanpa sales"].filter(Boolean).join(" ")}` },
    ],
    note: `${debtNote(RECEIVABLE)} ${NOTE_AGE}`,
    extra: [...EXTRA, "groupId", "salesCode", "sales"],
    order: sql`t."groupId" = 0, t."salesCode", t."groupId", t."party", t."partyId", t."due" NULLS LAST, t."docId"`,
    row: docRow(RECEIVABLE.side),
    query: (ctx) => sql`
      SELECT x.*, COALESCE(x."salesId", 0) AS "groupId", n."code" AS "salesCode", n."name" AS "sales"
      FROM (${openBillsAt(RECEIVABLE, ctx, overdue ? OVERDUE : undefined)}) x LEFT JOIN "Salesperson" n ON n."id" = x."salesId"`,
  });

function byRegion(sub: boolean, level: "wilayah" | "pelanggan" | "transaksi"): ReportDef {
  const a = area(sub);
  const label = sub ? "Sub Wilayah" : "Wilayah";
  const kind = level === "wilayah" ? label : `${label} ${level === "pelanggan" ? "Pelanggan" : "Transaksi"}`;
  const common = {
    slug: `piutang-${sub ? "sub-" : ""}wilayah${level === "wilayah" ? "" : `-${level}`}`,
    kind,
    title: `Laporan Piutang Per ${kind}`,
    description: `Piutang yang belum lunas menurut ${label.toLowerCase()} pelanggan.`,
    time: "date" as const,
    branch: true,
    filters: [customerRange, salesRanges[0], regionFilter],
    note: `${debtNote(RECEIVABLE)} Wilayah menurut data pelanggan saat ini.`,
  };
  const bills = (ctx: Parameters<typeof openBillsAt>[1]) => sql`(${openBillsAt(RECEIVABLE, ctx)}) x ${a.join}`;
  const MONEY = LEFT.slice(0, 2);
  const groups = [{ key: "areaId", head: (r: Record<string, string | number | null>) => `${label}: ${r.area}` }];
  if (level === "wilayah")
    return sqlReport({
      ...common,
      unit: "wilayah",
      columns: [col("area", label), ...MONEY],
      order: sql`t."id" = '0', t."area", t."id"`,
      query: (ctx) =>
        sql`SELECT COALESCE(${a.id}, 0)::text AS "id", ${a.name} AS "area", SUM(x."credit") AS "credit", SUM(x."left") AS "left" FROM ${bills(ctx)} GROUP BY 1, 2`,
    });
  if (level === "pelanggan")
    return sqlReport({
      ...common,
      unit: "pelanggan",
      columns: [col("code", "Pelanggan"), col("party", "Nama Pelanggan"), ...MONEY],
      groups,
      extra: ["areaId", "area"],
      order: sql`t."areaId" = 0, t."area", t."areaId", t."code", t."id"`,
      query: (ctx) => sql`
        SELECT x."partyId"::text AS "id", COALESCE(${a.id}, 0) AS "areaId", ${a.name} AS "area", x."code", x."party", SUM(x."credit") AS "credit", SUM(x."left") AS "left"
        FROM ${bills(ctx)} GROUP BY x."partyId", x."code", x."party", 2, 3`,
    });
  return sqlReport({
    ...common,
    unit: "faktur",
    columns: [col("party", "Pelanggan"), ...BILL, ...LEFT],
    groups,
    extra: [...EXTRA, "areaId", "area"],
    order: sql`t."areaId" = 0, t."area", t."areaId", t."party", t."partyId", t."due" NULLS LAST, t."docId"`,
    row: docRow(RECEIVABLE.side),
    query: (ctx) => sql`SELECT x.*, COALESCE(${a.id}, 0) AS "areaId", ${a.name} AS "area" FROM ${bills(ctx)}`,
  });
}

const menus = (d: Debt): ReportMenu[] => {
  const section = `Laporan ${d.side.debt}`;
  const one = (def: ReportDef): ReportMenu => ({ section, title: def.title, kinds: [def] });
  return [
    { section, title: `Laporan ${d.side.debt} Beredar`, kinds: [open(d, false), open(d, true)] },
    one(ages(d)),
    one(book(d)),
    one(mutation(d)),
    one(perBill(d)),
    one(payments(d)),
  ];
};
export const DEBT_MENUS: ReportMenu[] = [
  ...menus(PAYABLE),
  ...menus(RECEIVABLE),
  { section: "Laporan Piutang", title: "Laporan Piutang Per Sales", kinds: [bySales(false), bySales(true)] },
  {
    section: "Laporan Piutang",
    title: "Laporan Piutang Per Wilayah",
    kinds: [false, true].flatMap((sub) =>
      (["wilayah", "pelanggan", "transaksi"] as const).map((l) => byRegion(sub, l)),
    ),
  },
];
