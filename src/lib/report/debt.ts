// Laporan hutang dan piutang yang beredar, dihitung mundur ke tanggal yang dipilih (bukan keadaan sekarang).
// Yang dihitung hanya kejadian sampai akhir hari itu, jadi jumlahnya sama dengan saldo akun hutang atau piutang di hari yang sama.
import { Prisma } from "../../generated/prisma/client";
import { branchTable, localText } from "./context";
import { BUY, contains, docRow, EXTRA, numberFilter, partyFilter, SELL, type Side } from "./documents";
import { sqlReport, type SqlColumn } from "./sql-report";
import type { Filter, ReportCtx, ReportDef } from "./types";

const sql = Prisma.sql;
const none = Prisma.empty;
type Sql = Prisma.Sql;

/** Kedua sisi memakai rumus yang sama; isinya sama dengan payableFrom di lib/purchase/purchase-invoice.ts. */
export type Debt = { side: Side; slug: "hutang" | "piutang"; types: string[] };
export const PAYABLE: Debt = { side: BUY, slug: "hutang", types: ["PURCHASE", "OPENING_PAYABLE"] };
export const RECEIVABLE: Debt = { side: SELL, slug: "piutang", types: ["SALE", "OPENING_RECEIVABLE"] };

/**
 * Pihak: bila isiannya persis sebuah kode, hanya pihak itu (dipakai tautan antarlaporan, supaya "S1" tidak ikut membawa "S10").
 * Selain itu dicari di kode dan nama.
 */
export const partyWhere = (s: Side, v: string): Sql =>
  v
    ? sql`${contains(v, sql`p."code"`, sql`p."name"`)}
        AND (p."code" = ${v} OR NOT EXISTS (SELECT 1 FROM ${s.partySql.table} q WHERE q."code" = ${v}))`
    : none;

/** Tagihan yang belum lunas pada akhir hari ctx.to menurut zona waktu cabangnya. */
function openBillsAt(d: Debt, ctx: ReportCtx): Sql {
  const { values: v } = ctx;
  const s = d.side;
  const local = (c: Sql) => sql`(${c} AT TIME ZONE 'UTC' AT TIME ZONE b."tz")::date`;
  return sql`
    SELECT x.*, x."total" - x."left" AS "settled", GREATEST(x."days", 0) AS "late" FROM (
      SELECT d."id"::text AS "id", d."id" AS "docId", d."branchId", d."type", 1 AS "sign", d."date" AS "at", d."dueDate" AS "due", b."name" AS "branch",
        d."number", d."externalNo", ${localText(sql`d."date"`)} AS "day", ${localText(sql`d."dueDate"`)} AS "dueDay",
        p."id" AS "partyId", p."code", p."name" AS "party", d."total", ${ctx.to}::date - ${local(sql`d."dueDate"`)} AS "days",
        d."total"
          - COALESCE((SELECT SUM(CASE WHEN y."direction" = ${s.forward}::"PayDirection" THEN a."amount" + a."discount" ELSE -a."amount" - a."discount" END)
              FROM "PaymentAllocation" a JOIN "Payment" y ON y."id" = a."paymentId" WHERE a."documentId" = d."id" AND y."date" < b."until"), 0)
          - COALESCE((SELECT SUM(u."amount") FROM "DepositUsage" u WHERE u."invoiceDocumentId" = d."id"), 0)
          - COALESCE((SELECT SUM(o."amount") FROM "ReturnOffset" o JOIN "Document" r ON r."id" = o."returnDocumentId"
              WHERE o."targetDocumentId" = d."id" AND r."status" <> 'DRAFT' AND r."date" < b."until" AND (r."voidedAt" IS NULL OR r."voidedAt" >= b."until")), 0)
          AS "left"
      FROM ${branchTable(ctx)} JOIN "Document" d ON d."branchId" = b."id" JOIN ${s.partySql.table} p ON p."id" = ${s.partySql.id}
      WHERE d."type" = ANY(${d.types}::"DocType"[]) AND d."status" <> 'DRAFT' AND d."date" < b."until"
        AND (d."voidedAt" IS NULL OR d."voidedAt" >= b."until")
        ${contains(v.nomor ?? "", sql`d."number"`, sql`d."externalNo"`)} ${partyWhere(s, v.pihak)}
    ) x WHERE x."left" <> 0
      ${v.tempo === "lewat" ? sql`AND x."days" > 0` : v.tempo === "belum" ? sql`AND COALESCE(x."days", 0) <= 0` : none}`;
}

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
const note = (d: Debt) =>
  `Posisi pada akhir hari yang dipilih: pembayaran, potongan, retur, dan pembatalan sesudah tanggal itu belum dihitung. DP yang belum dipakai di faktur tidak mengurangi ${d.slug}. Jurnal manual ke akun ${d.slug} tidak termasuk.`;

/** Umur dalam hari sejak jatuh tempo; batas atas tiap kelompok. */
const AGES: [field: string, header: string, where: Sql][] = [
  ["a0", "Belum jatuh tempo", sql`COALESCE(x."days", 0) <= 0`],
  ["a1", "1-30 hari", sql`x."days" BETWEEN 1 AND 30`],
  ["a2", "31-60 hari", sql`x."days" BETWEEN 31 AND 60`],
  ["a3", "61-90 hari", sql`x."days" BETWEEN 61 AND 90`],
  ["a4", "Lebih dari 90 hari", sql`x."days" > 90`],
];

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
      filters: [partyFilter(s), numberFilter, dueFilter],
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
      note: `${note(d)} Sudah lunas mencakup uang, potongan, DP terpakai, dan retur.`,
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
      note: `${note(d)} Umur dihitung dari tanggal jatuh tempo. Klik nama ${s.party.toLowerCase()} untuk melihat fakturnya.`,
      order: sql`t."party", t."id"`,
      row: (r, ctx) => {
        const q = new URLSearchParams({
          sampai: ctx.to,
          cabang: ctx.branches.length > 1 ? "semua" : String(ctx.branches[0]?.id ?? ""),
          pihak: String(r.code),
        });
        return { href: `/laporan/hutang-piutang/${d.slug}-beredar?${q}` };
      },
      query: (ctx) => sql`
        SELECT x."partyId"::text AS "id", x."party", x."code", COUNT(*) AS "bills", SUM(x."left") AS "left",
          ${Prisma.join(AGES.map(([field, , where]) => sql`COALESCE(SUM(x."left") FILTER (WHERE ${where}), 0) AS ${Prisma.raw(`"${field}"`)}`))}
        FROM (${openBillsAt(d, ctx)}) x GROUP BY x."partyId", x."party", x."code"`,
    }),
  ];
}

export const DEBT_REPORTS: ReportDef[] = [...reports(PAYABLE), ...reports(RECEIVABLE)];
