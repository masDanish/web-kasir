// Neraca lajur, laba rugi, dan neraca. Semuanya dari jumlah jurnal yang sama dengan neraca saldo (accountSums).
// Jurnal tutup tahun tidak ikut di laba rugi, karena hanya memindahkan laba ke laba ditahan.
import { Prisma } from "../../generated/prisma/client";
import { startOfLocalDay } from "../core/dates";
import { branchTable } from "./context";
import { accountSums, ledgerLink, normalSign } from "./ledger";
import { sqlReport, type SqlColumn } from "./sql-report";
import type { ReportCtx, ReportDef, Row } from "./types";

const sql = Prisma.sql;
type Sql = Prisma.Sql;

const PROFIT = sql`('REVENUE', 'COGS', 'EXPENSE', 'OTHER_INCOME', 'OTHER_EXPENSE')`;
/** Kelompok laba rugi seperti iPOS. Pendapatan dan pendapatan lain menambah laba, sisanya mengurangi. */
const PROFIT_GROUPS: [key: string, title: string][] = [
  ["REVENUE", "Pendapatan"],
  ["COGS", "HPP"],
  ["EXPENSE", "Biaya"],
  ["OTHER_INCOME", "Pendapatan Lain"],
  ["OTHER_EXPENSE", "Biaya Lain"],
];
const OPERATING = sql`('REVENUE', 'COGS', 'EXPENSE')`;
const signed = (amount: Sql) =>
  sql`CASE WHEN s."section" IN ('REVENUE', 'OTHER_INCOME') THEN ${amount} ELSE -${amount} END`;
const yearStart = (ctx: Pick<ReportCtx, "to">) => `${ctx.to.slice(0, 4)}-01-01`;

/** Judul kelompok, satu baris per perkiraan, dan jumlahnya. `s` = "code", "account", "section", "amount". */
const sections = (list: [key: string, title: string][]) => sql`
  SELECT g."ord", g."sub", g."key" || g."sub" AS "id", NULL::text AS "code", CASE g."sub" WHEN 0 THEN g."title" ELSE 'Jumlah ' || CASE g."title" WHEN 'HPP' THEN 'HPP' ELSE lower(g."title") END END AS "account",
    CASE g."sub" WHEN 2 THEN COALESCE((SELECT SUM(s."amount") FROM s WHERE s."section" = g."key"), 0) END AS "amount"
  FROM (SELECT v.*, n."sub" FROM (VALUES ${Prisma.join(list.map(([k, t], i) => sql`(${k}::text, ${t}::text, ${(i + 1) * 10}::int)`))}) AS v("key", "title", "ord")
    CROSS JOIN (VALUES (0), (2)) AS n("sub")) g
  UNION ALL
  SELECT v."ord", 1, 'A' || s."section" || ':' || COALESCE(s."code", s."account"), s."code", s."account", s."amount"
  FROM s JOIN (VALUES ${Prisma.join(list.map(([k], i) => sql`(${k}::text, ${(i + 1) * 10}::int)`))}) AS v("key", "ord") ON v."key" = s."section"
  WHERE s."amount" <> 0`;
const AMOUNTS: SqlColumn[] = [
  { field: "account", header: "Perkiraan" },
  { field: "code", header: "Kode" },
  { field: "amount", header: "Jumlah (Rp)", kind: "money" },
];
const sectionRow =
  (from: (ctx: ReportCtx) => string) =>
  (r: Record<string, string | number | null>, ctx: ReportCtx): Partial<Row> =>
    r.sub === "0"
      ? { tone: "head" }
      : r.sub === "1"
        ? { level: 1, href: r.code === null ? undefined : ledgerLink(ctx, String(r.code), from(ctx)) }
        : { tone: "total" };
const SECTION_ORDER = sql`t."ord", t."sub", t."code", t."id"`;

const profitLoss = sqlReport({
  slug: "laba-rugi",
  title: "Laba Rugi",
  description: "Pendapatan, HPP, biaya, pendapatan lain, biaya lain, dan laba bersih untuk satu periode.",
  time: "period",
  branch: true,
  filters: [],
  columns: AMOUNTS,
  note: "Potongan penjualan mengurangi pendapatan, jadi bertanda minus. HPP sudah termasuk penyesuaian stok minus, yang tidak ada di laporan penjualan per item. Jurnal tutup tahun tidak ikut dihitung.",
  extra: ["sub"],
  order: SECTION_ORDER,
  row: sectionRow((ctx) => ctx.from),
  query: (ctx) => {
    const sum = (types: Sql) =>
      sql`COALESCE((SELECT SUM(${signed(sql`s."amount"`)}) FROM s WHERE s."section" IN ${types}), 0)`;
    return sql`
      WITH s AS (
        SELECT a."code", a."name" AS "account", a."type"::text AS "section", ${normalSign(sql`a."type"`)} * (x."debit" - x."credit") AS "amount"
        FROM (${accountSums(ctx, true)}) x JOIN "Account" a ON a."id" = x."accountId" WHERE a."type" IN ${PROFIT}
      )
      ${sections(PROFIT_GROUPS)}
      UNION ALL SELECT 25, 3, 'KOTOR', NULL, 'Laba (rugi) kotor', ${sum(sql`('REVENUE', 'COGS')`)}
      UNION ALL SELECT 35, 3, 'USAHA', NULL, 'Laba (rugi) usaha', ${sum(OPERATING)}
      UNION ALL SELECT 99, 3, 'BERSIH', NULL, 'Laba (rugi) bersih', ${sum(PROFIT)}`;
  },
});

/** Laba rugi bulan berjalan di samping jumlahnya sejak Januari, keduanya sampai tanggal yang dipilih. */
const yearToDate = sqlReport({
  slug: "laba-rugi-ytd",
  title: "Laba Rugi Sejak Awal Tahun",
  description: "Laba rugi bulan berjalan dan jumlahnya sejak Januari, berdampingan.",
  time: "date",
  branch: true,
  filters: [],
  columns: [
    { field: "account", header: "Perkiraan" },
    { field: "code", header: "Kode" },
    { field: "month", header: "Bulan ini (Rp)", kind: "money" },
    { field: "amount", header: "Sejak 1 Januari (Rp)", kind: "money" },
  ],
  note: "Bulan ini dihitung dari tanggal 1 sampai tanggal yang dipilih. Jurnal tutup tahun tidak ikut dihitung. Klik perkiraannya untuk melihat buku besar sejak 1 Januari.",
  extra: ["sub"],
  order: SECTION_ORDER,
  row: sectionRow(yearStart),
  query: (ctx) => {
    const since = (day: string) => ({
      branches: ctx.branches.map((b) => ({ ...b, from: startOfLocalDay(day, b.timezone)! })),
    });
    const sums = (day: string) => accountSums(since(day), true);
    const total = (column: Sql, types: Sql) =>
      sql`COALESCE((SELECT SUM(${signed(column)}) FROM s WHERE s."section" IN ${types}), 0)`;
    const line = (ord: number, id: string, title: string, types: Sql) =>
      sql`UNION ALL SELECT ${ord}::int, 3, ${id}::text, NULL, ${title}::text, ${total(sql`s."month"`, types)}, ${total(sql`s."amount"`, types)}`;
    const groups = sql`(VALUES ${Prisma.join(PROFIT_GROUPS.map(([k, t], i) => sql`(${k}::text, ${t}::text, ${(i + 1) * 10}::int)`))}) AS v("key", "title", "ord")`;
    return sql`
      WITH s AS (
        SELECT a."code", a."name" AS "account", a."type"::text AS "section", ${normalSign(sql`a."type"`)} * (y."debit" - y."credit") AS "amount",
          ${normalSign(sql`a."type"`)} * COALESCE(m."debit" - m."credit", 0) AS "month"
        FROM (${sums(yearStart(ctx))}) y LEFT JOIN (${sums(`${ctx.to.slice(0, 8)}01`)}) m ON m."accountId" = y."accountId"
          JOIN "Account" a ON a."id" = y."accountId" WHERE a."type" IN ${PROFIT}
      )
      SELECT v."ord", 0 AS "sub", v."key" || '0' AS "id", NULL::text AS "code", v."title" AS "account", NULL::numeric AS "month", NULL::numeric AS "amount" FROM ${groups}
      UNION ALL SELECT v."ord", 1, 'A' || s."code", s."code", s."account", s."month", s."amount" FROM s JOIN ${groups} ON v."key" = s."section" WHERE s."amount" <> 0 OR s."month" <> 0
      UNION ALL SELECT v."ord", 2, v."key" || '2', NULL, 'Jumlah ' || CASE v."key" WHEN 'COGS' THEN 'HPP' ELSE lower(v."title") END,
        COALESCE((SELECT SUM(s."month") FROM s WHERE s."section" = v."key"), 0), COALESCE((SELECT SUM(s."amount") FROM s WHERE s."section" = v."key"), 0) FROM ${groups}
      ${line(25, "KOTOR", "Laba (rugi) kotor", sql`('REVENUE', 'COGS')`)}
      ${line(35, "USAHA", "Laba (rugi) usaha", OPERATING)}
      ${line(99, "BERSIH", "Laba (rugi) bersih", PROFIT)}`;
  },
});

const balanceSheet = sqlReport({
  slug: "neraca",
  title: "Neraca",
  description: "Aktiva, kewajiban, dan modal perusahaan pada satu tanggal.",
  time: "date",
  branch: true,
  filters: [],
  columns: AMOUNTS,
  note: "Laba tahun berjalan dihitung sejak 1 Januari dan belum dipindahkan ke laba ditahan. Sesudah tutup tahun angkanya sudah masuk laba ditahan. Jumlah aktiva harus sama dengan jumlah kewajiban dan modal.",
  extra: ["sub"],
  order: SECTION_ORDER,
  row: sectionRow(yearStart),
  query: (ctx) => {
    // batas periode digeser ke awal tahun: "open" = sampai akhir tahun lalu, sisanya tahun berjalan
    const branches = ctx.branches.map((b) => ({ ...b, from: startOfLocalDay(yearStart(ctx), b.timezone)! }));
    const total = (sections: Sql) => sql`COALESCE((SELECT SUM(s."amount") FROM s WHERE s."section" IN ${sections}), 0)`;
    const other = sql`('LIABILITY', 'EQUITY')`;
    return sql`
      WITH x AS (SELECT y.*, a."code", a."name", a."type" FROM (${accountSums({ branches })}) y JOIN "Account" a ON a."id" = y."accountId"),
      s AS (
        SELECT x."code", x."name" AS "account", x."type"::text AS "section", ${normalSign(sql`x."type"`)} * (x."open" + x."debit" - x."credit") AS "amount"
        FROM x WHERE x."type" NOT IN ${PROFIT}
        UNION ALL SELECT NULL, 'Laba (rugi) belum ditutup dari tahun lalu', 'EQUITY', COALESCE(SUM(-x."open"), 0) FROM x WHERE x."type" IN ${PROFIT}
        UNION ALL SELECT NULL, 'Laba (rugi) tahun berjalan', 'EQUITY', COALESCE(SUM(x."credit" - x."debit"), 0) FROM x WHERE x."type" IN ${PROFIT}
      )
      ${sections([
        ["ASSET", "Aktiva"],
        ["LIABILITY", "Kewajiban"],
        ["EQUITY", "Modal"],
      ])}
      UNION ALL SELECT 90, 3, 'PASIVA', NULL, 'Jumlah kewajiban dan modal', ${total(other)}
      UNION ALL SELECT 99, 3, 'SELISIH', NULL, 'Selisih (neraca tidak seimbang)', ${total(sql`('ASSET')`)} - ${total(other)} WHERE ${total(sql`('ASSET')`)} <> ${total(other)}`;
  },
});

const PAIRS = [
  ["plain", "Neraca saldo"],
  ["adjust", "Penyesuaian"],
  ["adjusted", "Disesuaikan"],
  ["profit", "Laba rugi"],
  ["sheet", "Neraca"],
] as const;
const worksheet = sqlReport({
  slug: "neraca-lajur",
  title: "Neraca Lajur",
  description: "Neraca saldo, penyesuaian, laba rugi, dan neraca dalam satu tabel.",
  time: "period",
  branch: true,
  filters: [{ type: "check", name: "ribuan", label: "Angka dibagi 1000" }],
  columns: [
    { field: "code", header: "Kode" },
    { field: "account", header: "Perkiraan" },
    ...PAIRS.flatMap(([f, h]): SqlColumn[] => [
      { field: `${f}D`, header: `${h} debit`, kind: "money", sum: true },
      { field: `${f}K`, header: `${h} kredit`, kind: "money", sum: true },
    ]),
  ],
  note: "Penyesuaian adalah jurnal manual bertanda penyesuaian di dalam periode. Saldo laba rugi dihitung sejak tutup tahun terakhir, jadi sama dengan Laporan Laba Rugi bila periodenya mulai 1 Januari dan tahun sebelumnya sudah ditutup. Jurnal tutup tahun di dalam periode tidak ikut.",
  extra: ["ord"],
  order: sql`t."ord", t."code", t."id"`,
  row: (r, ctx) => (r.ord === "2" ? { tone: "total" } : { href: ledgerLink(ctx, String(r.code)) }),
  query: (ctx) => {
    const by = ctx.values.ribuan ? sql`/ 1000` : Prisma.empty;
    const pair = (v: Sql, f: string) =>
      sql`GREATEST(${v}, 0) ${by} AS ${Prisma.raw(`"${f}D"`)}, GREATEST(-(${v}), 0) ${by} AS ${Prisma.raw(`"${f}K"`)}`;
    const inProfit = sql`CASE WHEN z."isProfit" THEN z."net" ELSE 0 END`;
    const inSheet = sql`CASE WHEN z."isProfit" THEN 0 ELSE z."net" END`;
    return sql`
      WITH z AS (
        SELECT a."id", a."code", a."name" AS "account", a."type" IN ${PROFIT} AS "isProfit", x."open" + x."debit" - x."credit" AS "net", COALESCE(p."value", 0) AS "adjust"
        FROM (${accountSums(ctx, true)}) x JOIN "Account" a ON a."id" = x."accountId"
          LEFT JOIN (
            SELECT l."accountId", SUM(l."debit" - l."credit") AS "value"
            FROM ${branchTable(ctx)} JOIN "Journal" j ON j."branchId" = b."id" AND j."isAdjustment" AND j."date" >= b."from" AND j."date" < b."until"
              JOIN "JournalLine" l ON l."journalId" = j."id" GROUP BY l."accountId"
          ) p ON p."accountId" = x."accountId"
        WHERE x."moves" > 0 OR x."open" <> 0
      ), n AS (SELECT COALESCE(SUM(z."net"), 0) AS "loss" FROM z WHERE z."isProfit")
      SELECT z."id"::text AS "id", 1 AS "ord", z."code", z."account", ${pair(sql`z."net" - z."adjust"`, "plain")}, ${pair(sql`z."adjust"`, "adjust")},
        ${pair(sql`z."net"`, "adjusted")}, ${pair(inProfit, "profit")}, ${pair(inSheet, "sheet")}
      FROM z
      UNION ALL
      SELECT 'LABA', 2, NULL, CASE WHEN n."loss" > 0 THEN 'Rugi bersih' ELSE 'Laba bersih' END, 0, 0, 0, 0, 0, 0, ${pair(sql`-n."loss"`, "profit")}, ${pair(sql`n."loss"`, "sheet")}
      FROM n WHERE EXISTS (SELECT 1 FROM z)`;
  },
});

export const STATEMENT_REPORTS: ReportDef[] = [worksheet, profitLoss, yearToDate, balanceSheet];
