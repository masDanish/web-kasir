// Laporan bergrafik: item terbaik, penjualan harian dan bulanan, kedatangan pelanggan (2026-12-16, mengikuti daftar laporan iPOS).
// Grafiknya digambar dari tabel di bawahnya (`chart`), jadi angka grafik, tabel, cetakan, dan CSV selalu sama.
import { Prisma } from "../../generated/prisma/client";
import { startOfLocalDay } from "../core/dates";
import { branchTable } from "./context";
import { regionFilter, saleKindFilter } from "./documents";
import { monthText } from "./format";
import { categoryFilter } from "./master";
import { idsWhere } from "./parts";
import { saleLines } from "./sales-summary";
import { sqlReport, type SqlColumn } from "./sql-report";
import type { Filter, Option, ReportCtx, ReportDef } from "./types";

const sql = Prisma.sql;
const none = Prisma.empty;

const money = (field: string, header: string): SqlColumn => ({
  field,
  header: `${header} (Rp)`,
  kind: "money",
  sum: true,
});
const count = (field: string, header: string): SqlColumn => ({ field, header, kind: "qty", sum: true });

// ---------- ITEM TERBAIK ----------

const LIMITS = ["10", "5", "20", "50"];
const limitFilter: Filter = {
  type: "select",
  name: "terbaik",
  label: "Tampilkan",
  options: LIMITS.map((v) => ({ value: v, label: `${v} terbaik` })),
};
const measureFilter: Filter = {
  type: "select",
  name: "ukur",
  label: "Menurut",
  options: [
    { value: "nilai", label: "Nilai penjualan" },
    { value: "jumlah", label: "Jumlah terjual" },
  ],
};
const returnFilter: Filter = {
  type: "select",
  name: "retur",
  label: "Retur",
  options: [
    { value: "kurangi", label: "Dikurangi retur" },
    { value: "abaikan", label: "Tanpa dikurangi retur" },
  ],
};
const byQty = (v: Record<string, string>) => v.ukur === "jumlah";
const bestItems = sqlReport({
  slug: "grafik-item",
  title: "Grafik Item Terbaik",
  description: "Barang yang paling laku menurut nilai atau jumlahnya.",
  time: "period",
  branch: true,
  unit: "barang",
  filters: [
    measureFilter,
    limitFilter,
    {
      ...(categoryFilter as { options: Option[] }),
      type: "multi",
      name: "jenis",
      label: "Jenis item",
      all: "semua jenis",
    },
    saleKindFilter,
    returnFilter,
  ],
  columns: [
    { field: "name", header: "Nama barang" },
    { field: "code", header: "Kode barang" },
    { field: "qty", header: "Jumlah", kind: "qty" },
    { field: "unit", header: "Satuan" },
    money("net", "Penjualan"),
  ],
  chart: (v) => ({ form: "bar", label: "Nama barang", value: byQty(v) ? "Jumlah" : "Penjualan (Rp)" }),
  note: "Jumlah dalam satuan dasar. Nilai setelah semua diskon, tanpa pajak dan biaya lain. Pembatalan mengurangi di tanggal batalnya. Totalnya hanya untuk barang yang tampil.",
  order: (ctx) => (byQty(ctx.values) ? sql`t."qty" DESC, t."name", t."id"` : sql`t."net" DESC, t."name", t."id"`),
  query: (ctx) => {
    const by = byQty(ctx.values) ? sql`g."qty"` : sql`g."net"`;
    return sql`
      SELECT g."itemId"::text AS "id", i."code", i."name", g."qty", g."net",
        (SELECT u."name" FROM "ItemUnit" iu JOIN "Unit" u ON u."id" = iu."unitId" WHERE iu."itemId" = i."id" AND iu."conversion" = 1 ORDER BY iu."id" LIMIT 1) AS "unit"
      FROM (
        SELECT x."itemId", SUM(CASE WHEN x."back" THEN -x."qty" ELSE x."qty" END) AS "qty", SUM(CASE WHEN x."back" THEN -x."net" ELSE x."net" END) AS "net"
        FROM (${saleLines(ctx)}) x ${ctx.values.retur === "abaikan" ? sql`WHERE NOT x."back"` : none} GROUP BY x."itemId"
      ) g JOIN "Item" i ON i."id" = g."itemId" WHERE ${by} > 0 ORDER BY ${by} DESC, i."name", i."id" LIMIT ${Number(ctx.values.terbaik) || 10}`;
  },
});

// ---------- HARIAN DAN BULANAN ----------

/** Nota, penjualan, dan retur tiap hari atau bulan; waktu tanpa penjualan tetap tampil dengan angka nol. */
const perTime = (ctx: ReportCtx, from: string, to: string, step: "day" | "month") => sql`
  SELECT to_char(k."at", 'YYYY-MM-DD') AS "id", to_char(k."at", 'YYYY-MM-DD') AS "day", COALESCE(g."docs", 0) AS "docs",
    COALESCE(g."gross", 0) AS "gross", COALESCE(g."refund", 0) AS "refund", COALESCE(g."gross" - g."refund", 0) AS "net"
  FROM generate_series(${from}::timestamp, ${to}::timestamp, ${Prisma.raw(`'1 ${step}'::interval`)}) AS k("at") LEFT JOIN (
    SELECT date_trunc(${Prisma.raw(`'${step}'`)}, x."at" AT TIME ZONE 'UTC' AT TIME ZONE x."tz") AS "at",
      COUNT(DISTINCT x."docId") FILTER (WHERE NOT x."back" AND x."sign" = 1) - COUNT(DISTINCT x."docId") FILTER (WHERE NOT x."back" AND x."sign" = -1) AS "docs",
      COALESCE(SUM(x."net") FILTER (WHERE NOT x."back"), 0) AS "gross", COALESCE(SUM(x."net") FILTER (WHERE x."back"), 0) AS "refund"
    FROM (${saleLines(ctx)}) x GROUP BY 1
  ) g ON g."at" = k."at"`;
const TIME_COLUMNS: SqlColumn[] = [
  count("docs", "Jumlah nota"),
  money("gross", "Penjualan"),
  money("refund", "Retur"),
  money("net", "Penjualan bersih"),
];
const NET = "Penjualan bersih (Rp)";
const NOTE_TIME =
  "Nilai setelah semua diskon, tanpa pajak dan biaya lain. Pembatalan mengurangi di tanggal batalnya, jadi bisa ada nilai minus.";
const daily = sqlReport({
  slug: "grafik-harian",
  title: "Grafik Penjualan Harian",
  description: "Penjualan bersih tiap hari di dalam periode.",
  time: "month",
  branch: true,
  unit: "hari",
  filters: [saleKindFilter, categoryFilter, regionFilter],
  columns: [{ field: "day", header: "Tanggal", kind: "date" }, ...TIME_COLUMNS],
  chart: () => ({ form: "column", label: "Tanggal", value: NET }),
  note: NOTE_TIME,
  order: sql`t."id"`,
  query: (ctx) => perTime(ctx, ctx.from, ctx.to, "day"),
});

const yearFilter: Filter = {
  type: "select",
  name: "tahun",
  label: "Tahun",
  options: async (db) => {
    const first = await db.document.aggregate({ _min: { date: true } });
    const now = new Date().getUTCFullYear();
    const from = Math.min(first._min.date?.getUTCFullYear() ?? now, now);
    return Array.from({ length: now - from + 1 }, (_, i) => ({ value: String(now - i), label: String(now - i) }));
  },
};
/** Batas waktu cabang digeser ke satu tahun penuh menurut zona waktunya. */
const wholeYear = (ctx: ReportCtx, year: number): ReportCtx => ({
  ...ctx,
  branches: ctx.branches.map((b) => ({
    ...b,
    from: startOfLocalDay(`${year}-01-01`, b.timezone)!,
    until: startOfLocalDay(`${year + 1}-01-01`, b.timezone)!,
  })),
});
const monthly = sqlReport({
  slug: "grafik-bulanan",
  title: "Grafik Penjualan Bulanan",
  description: "Penjualan bersih tiap bulan dalam satu tahun.",
  time: "none",
  branch: true,
  unit: "bulan",
  filters: [yearFilter, saleKindFilter, categoryFilter, regionFilter],
  columns: [{ field: "day", header: "Bulan", label: monthText }, ...TIME_COLUMNS],
  chart: () => ({ form: "column", label: "Bulan", value: NET }),
  note: NOTE_TIME,
  order: sql`t."id"`,
  query: (ctx) => {
    const year = Number(ctx.values.tahun);
    return perTime(wholeYear(ctx, year), `${year}-01-01`, `${year}-12-01`, "month");
  },
});

// ---------- KEDATANGAN ----------

const WEEKDAYS = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"];
const SLOTS = {
  jam: { label: "Jam", part: sql`hour`, from: 0, to: 23, text: (n: number) => `${String(n).padStart(2, "0")}.00` },
  hari: { label: "Hari dalam seminggu", part: sql`isodow`, from: 1, to: 7, text: (n: number) => WEEKDAYS[n - 1] },
  tanggal: { label: "Tanggal dalam sebulan", part: sql`day`, from: 1, to: 31, text: (n: number) => `Tgl ${n}` },
};
type Slot = keyof typeof SLOTS;
const visits = sqlReport({
  slug: "grafik-kedatangan",
  title: "Grafik Kedatangan Pelanggan",
  description: "Jumlah nota kasir menurut jam, hari, atau tanggal, untuk melihat waktu ramai.",
  time: "month",
  branch: true,
  filters: [
    {
      type: "select",
      name: "tgl",
      label: "Tanggal",
      all: "1 Bulan",
      options: Array.from({ length: 31 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) })),
    },
    {
      type: "select",
      name: "menurut",
      label: "Kelompokkan menurut",
      options: Object.entries(SLOTS).map(([value, s]) => ({ value, label: s.label })),
    },
  ],
  columns: [
    {
      field: "slot",
      header: "Waktu",
      label: (v) => {
        const [kind, n] = v.split(":");
        return SLOTS[kind as Slot].text(Number(n));
      },
    },
    count("docs", "Jumlah nota"),
    { field: "members", header: "Pelanggan terdaftar", kind: "qty" },
    money("total", "Total nota"),
  ],
  chart: () => ({ form: "column", label: "Waktu", value: "Jumlah nota" }),
  note: "Satu nota kasir dihitung satu kedatangan, menurut jam cabang. Faktur tidak ikut karena jam kedatangannya tidak dicatat. Nota yang dibatalkan tidak dihitung.",
  order: sql`t."n"`,
  query: (ctx) => {
    const by = (ctx.values.menurut || "jam") as Slot;
    const { part, from, to } = SLOTS[by];
    return sql`
      SELECT k."n"::text AS "id", k."n", ${by}::text || ':' || k."n" AS "slot", COALESCE(g."docs", 0) AS "docs", COALESCE(g."members", 0) AS "members", COALESCE(g."total", 0) AS "total"
      FROM generate_series(${from}::int, ${to}::int) AS k("n") LEFT JOIN (
        SELECT EXTRACT(${part} FROM d."date" AT TIME ZONE 'UTC' AT TIME ZONE b."tz")::int AS "n", COUNT(*) AS "docs", COUNT(DISTINCT d."customerId") AS "members", SUM(d."total") AS "total"
        FROM ${branchTable(ctx)} JOIN "Document" d ON d."branchId" = b."id" AND d."type" = 'POS_SALE' AND d."status" = 'POSTED' AND d."date" >= b."from" AND d."date" < b."until"
        WHERE TRUE ${idsWhere(sql`EXTRACT(day FROM d."date" AT TIME ZONE 'UTC' AT TIME ZONE b."tz")::int`, ctx.values.tgl)}
        GROUP BY 1
      ) g ON g."n" = k."n"`;
  },
});

export const SALES_CHART_REPORTS: ReportDef[] = [
  { ...bestItems, kind: "Item Terbaik" },
  { ...daily, kind: "Penjualan Harian" },
  { ...monthly, kind: "Penjualan Bulanan" },
  { ...visits, kind: "Kedatangan Pelanggan" },
];
