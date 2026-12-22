// Buku besar dan neraca saldo. Keduanya hanya menjumlahkan baris jurnal, jadi tidak mungkin berbeda dari buku besar.
import { Prisma, type AccountType } from "../../generated/prisma/client";
import { ACCOUNT_TYPE_LABEL } from "../accounting/account-types";
import { journalLabel } from "../accounting/journal-view";
import { accountFilter } from "./books";
import { branchTable, localText } from "./context";
import { contains } from "./documents";
import { sqlReport } from "./sql-report";
import type { ReportCtx, ReportDef } from "./types";

const sql = Prisma.sql;
const none = Prisma.empty;
type Sql = Prisma.Sql;

/** Aset, HPP, dan beban bertambah di debit; yang lain di kredit. Dipakai supaya saldo yang wajar selalu positif. */
export const normalSign = (type: Sql) =>
  sql`CASE WHEN ${type} IN ('ASSET', 'COGS', 'EXPENSE', 'OTHER_EXPENSE') THEN 1 ELSE -1 END`;

/**
 * Jumlah tiap akun dari jurnal cabang terpilih: "open" saldo sebelum periode (debit - kredit), "debit" dan "credit" di dalam periode.
 * beforeClosing = jurnal tutup tahun di dalam periode tidak ikut, supaya pendapatan dan bebannya masih terlihat.
 */
export const accountSums = (ctx: Pick<ReportCtx, "branches">, beforeClosing = false) => sql`
  SELECT l."accountId", COALESCE(SUM(l."debit" - l."credit") FILTER (WHERE j."date" < b."from"), 0) AS "open",
    COALESCE(SUM(l."debit") FILTER (WHERE j."date" >= b."from"), 0) AS "debit",
    COALESCE(SUM(l."credit") FILTER (WHERE j."date" >= b."from"), 0) AS "credit", COUNT(*) FILTER (WHERE j."date" >= b."from") AS "moves"
  FROM ${branchTable(ctx)} JOIN "Journal" j ON j."branchId" = b."id" AND j."date" < b."until" JOIN "JournalLine" l ON l."journalId" = j."id"
  ${beforeClosing ? sql`WHERE NOT (j."refType" IN ('TUTUP_TAHUN', 'TUTUP_TAHUN_VOID') AND j."date" >= b."from")` : none}
  GROUP BY l."accountId"`;

/** Kode yang diketik persis berarti hanya akun itu (dipakai tautan dari neraca saldo); selain itu dicari di kode dan nama. */
const accountWhere = (v: string) =>
  v
    ? sql`${contains(v, sql`a."code"`, sql`a."name"`)} AND (a."code" = ${v} OR NOT EXISTS (SELECT 1 FROM "Account" q WHERE q."code" = ${v}))`
    : none;

/** Buku besar satu akun dengan cabang dan tanggal yang sama. */
export const ledgerLink = (ctx: ReportCtx, code: string, from = ctx.from) =>
  `/laporan/akuntansi/buku-besar?${new URLSearchParams({
    dari: from,
    sampai: ctx.to,
    cabang: ctx.branches.length > 1 ? "semua" : String(ctx.branches[0]?.id ?? ""),
    akun: code,
  })}`;

const ledger = sqlReport({
  slug: "buku-besar",
  title: "Buku Besar",
  description: "Semua mutasi tiap perkiraan beserta saldo berjalannya.",
  time: "period",
  branch: true,
  filters: [accountFilter],
  columns: [
    { field: "number", header: "Nomor jurnal" },
    { field: "day", header: "Tanggal", kind: "date" },
    { field: "branch", header: "Cabang", multi: true },
    { field: "code", header: "Kode" },
    { field: "account", header: "Perkiraan" },
    {
      field: "debit",
      header: "Debit (Rp)",
      kind: "money",
      total: sql`COALESCE(SUM(t."debit") FILTER (WHERE t."ord" = 1), 0)`,
    },
    {
      field: "credit",
      header: "Kredit (Rp)",
      kind: "money",
      total: sql`COALESCE(SUM(t."credit") FILTER (WHERE t."ord" = 1), 0)`,
    },
    { field: "balance", header: "Saldo (Rp)", kind: "money" },
    { field: "refType", header: "Transaksi", label: journalLabel },
    { field: "refNo", header: "Nomor transaksi" },
    { field: "note", header: "Keterangan" },
  ],
  note: "Saldo aset, HPP, dan beban positif di debit; saldo kewajiban, ekuitas, dan pendapatan positif di kredit. Saldo minus berarti sebaliknya. Total debit dan kredit sama bila semua perkiraan ditampilkan. Perkiraan yang tampil bisa dibatasi di Role & Hak Akses.",
  extra: ["journalId", "branchId", "ord"],
  order: sql`t."code", t."accountId", t."ord", t."at", t."journalId", t."lineId"`,
  row: (r, ctx) =>
    r.ord === "0"
      ? { tone: "head" }
      : r.ord === "2"
        ? { tone: "total" }
        : {
            href: Number(r.branchId) === ctx.active.id && ctx.can("jurnal.view") ? `/jurnal/${r.journalId}` : undefined,
          },
  query: ({ values: v, ledgerAccounts: own = [], ...ctx }) => sql`
    WITH s AS (
      SELECT x.*, a."code", a."name" AS "account", ${normalSign(sql`a."type"`)} AS "normal" FROM (${accountSums(ctx)}) x JOIN "Account" a ON a."id" = x."accountId"
      WHERE (x."moves" > 0 OR x."open" <> 0) ${accountWhere(v.akun)} ${own.length ? sql`AND a."id" = ANY(${own})` : none}
    )
    SELECT 'A' || s."accountId" AS "id", 0 AS "ord", s."accountId", NULL::timestamp AS "at", NULL::int AS "journalId", NULL::int AS "lineId", NULL::int AS "branchId",
      NULL::text AS "branch", 'Saldo awal' AS "number", ${ctx.from}::text AS "day", s."code", s."account", NULL::text AS "refType", NULL::text AS "refNo",
      NULL::numeric AS "debit", NULL::numeric AS "credit", s."normal" * s."open" AS "balance", NULL::text AS "note"
    FROM s
    UNION ALL
    SELECT 'L' || l."id", 1, s."accountId", j."date", j."id", l."id", j."branchId", b."name", j."number", ${localText(sql`j."date"`)}, s."code", s."account",
      j."refType", j."refNo", l."debit", l."credit",
      s."normal" * (s."open" + SUM(l."debit" - l."credit") OVER (PARTITION BY s."accountId" ORDER BY j."date", j."id", l."id")), j."note"
    FROM ${branchTable(ctx)} JOIN "Journal" j ON j."branchId" = b."id" AND j."date" >= b."from" AND j."date" < b."until"
      JOIN "JournalLine" l ON l."journalId" = j."id" JOIN s ON s."accountId" = l."accountId"
    UNION ALL
    SELECT 'Z' || s."accountId", 2, s."accountId", NULL, NULL, NULL, NULL, NULL, 'Saldo akhir', ${ctx.to}::text, s."code", s."account", NULL, NULL,
      s."debit", s."credit", s."normal" * (s."open" + s."debit" - s."credit"), NULL
    FROM s`,
});

const trial = sqlReport({
  slug: "neraca-saldo",
  title: "Neraca Saldo",
  description: "Saldo awal, mutasi, dan saldo akhir semua perkiraan.",
  time: "period",
  branch: true,
  unit: "perkiraan",
  filters: [
    {
      type: "select",
      name: "tutup",
      label: "Jurnal tutup tahun",
      all: "Termasuk",
      options: [{ value: "sebelum", label: "Tidak termasuk" }],
    },
  ],
  columns: [
    { field: "code", header: "Kode" },
    { field: "account", header: "Perkiraan" },
    { field: "openDebit", header: "Awal debit (Rp)", kind: "money", sum: true },
    { field: "openCredit", header: "Awal kredit (Rp)", kind: "money", sum: true },
    { field: "debit", header: "Mutasi debit (Rp)", kind: "money", sum: true },
    { field: "credit", header: "Mutasi kredit (Rp)", kind: "money", sum: true },
    { field: "endDebit", header: "Akhir debit (Rp)", kind: "money", sum: true },
    { field: "endCredit", header: "Akhir kredit (Rp)", kind: "money", sum: true },
    { field: "type", header: "Tipe", label: (t) => ACCOUNT_TYPE_LABEL[t as AccountType] },
  ],
  note: "Perkiraan tanpa saldo dan tanpa mutasi tidak tampil. Jumlah debit dan kredit tiap pasang kolom harus sama.",
  order: sql`t."code", t."id"`,
  row: (r, ctx) => ({
    href: ledgerLink(ctx, String(r.code)),
  }),
  query: ({ values: v, ...ctx }) => sql`
    SELECT x.*, GREATEST(x."open", 0) AS "openDebit", GREATEST(-x."open", 0) AS "openCredit", GREATEST(x."end", 0) AS "endDebit", GREATEST(-x."end", 0) AS "endCredit"
    FROM (
      SELECT a."id"::text AS "id", a."code", a."name" AS "account", a."type", s."open", s."debit", s."credit", s."open" + s."debit" - s."credit" AS "end"
      FROM (${accountSums(ctx, v.tutup === "sebelum")}) s JOIN "Account" a ON a."id" = s."accountId" WHERE s."moves" > 0 OR s."open" <> 0
    ) x`,
});

export const LEDGER_REPORTS: ReportDef[] = [ledger, trial];
