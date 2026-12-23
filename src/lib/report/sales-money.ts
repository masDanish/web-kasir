// Laporan komisi sales, dan uang nontunai (kartu, QRIS, transfer, e-money, BG/cek) dari penjualan.
import { Prisma, type PayMethod } from "../../generated/prisma/client";
import { METHOD_LABEL } from "../pos/shift";
import { COMMISSION_SYSTEMS } from "../sales/commission";
import { branchTable, localText } from "./context";
import {
  contains,
  dayOf,
  docEvents,
  docRow,
  EXTRA,
  NET,
  NOTE_VOID,
  numberFilter,
  partyFilter,
  REMARK,
  saleKindFilter,
  salespersonFilter,
  SELL,
} from "./documents";
import { idsWhere } from "./parts";
import { sqlReport, type SqlColumn } from "./sql-report";
import type { Filter, ReportCtx, ReportDef } from "./types";

const sql = Prisma.sql;
const none = Prisma.empty;
const money = (field: string, header: string): SqlColumn => ({
  field,
  header: `${header} (Rp)`,
  kind: "money",
  sum: true,
});

// ---------- KOMISI ----------

/** Sistem komisi yang dipakai nota itu. Nota dari sebelum 2026-12-16 tidak punya sistem dan nilainya dibagi rata. */
const SYSTEM = sql`CASE ds."commissionSystem" ${Prisma.join(
  Object.entries(COMMISSION_SYSTEMS).map(([k, label]) => sql`WHEN ${k}::"CommissionSystem" THEN ${label}`),
  " ",
)} ELSE 'Cara lama, dibagi ' || c."people" END`;

/**
 * Satu baris per sales per kejadian dokumen. Komisi dibaca dari dokumennya (dihitung saat transaksi), bukan dari
 * isian di master sekarang. Komisi retur sudah tersimpan minus; pembatalan membalik tandanya.
 */
export const commissionLines = ({ values: v, ...ctx }: ReportCtx) => sql`
  SELECT d."id" || ':' || ds."position" || ':' || e."sign" AS "id", d."id" AS "docId", d."branchId", d."type", e."sign", e."at", e."branch",
    ds."position", ds."salespersonId", d."number", ${dayOf(true)} AS "day", n."code", n."name" AS "person", COALESCE(p."name", 'Umum') AS "party",
    CASE d."type" WHEN 'POS_SALE' THEN 'Kasir' WHEN 'SALE' THEN 'Faktur' ELSE 'Retur' END AS "kind", ${REMARK}, ${SYSTEM} AS "system",
    e."sign" * k."dir" * ${NET} AS "net",
    e."sign" * k."dir" * CASE WHEN ds."commissionSystem" IS NULL THEN ROUND(${NET} / c."people", 2) ELSE ${NET} END AS "share", e."sign" * ds."commission" AS "commission"
  FROM ${docEvents({ ...ctx, values: v }, ["SALE", "POS_SALE", "SALES_RETURN"])} e JOIN "Document" d ON d."id" = e."docId"
    JOIN "DocumentSales" ds ON ds."documentId" = d."id" JOIN "Salesperson" n ON n."id" = ds."salespersonId"
    CROSS JOIN LATERAL (SELECT COUNT(*) AS "people" FROM "DocumentSales" o WHERE o."documentId" = d."id") c
    CROSS JOIN LATERAL (SELECT CASE d."type" WHEN 'SALES_RETURN' THEN -1 ELSE 1 END AS "dir") k
    LEFT JOIN "Document" s ON s."id" = d."sourceId" AND d."type" = 'SALES_RETURN'
    LEFT JOIN "Customer" p ON p."id" = d."customerId"
  WHERE TRUE ${contains(v.nomor ?? "", sql`d."number"`)} ${contains(v.pihak, sql`p."code"`, sql`p."name"`)}
    ${idsWhere(sql`ds."salespersonId"`, v.sales)} ${v.posisi ? sql`AND ds."position" = ${Number(v.posisi)}` : none}
    ${v.macam ? sql`AND COALESCE(s."type", d."type") = ${v.macam}::"DocType"` : none}`;
const NOTE_COMMISSION =
  "Komisi dihitung saat transaksi menurut sistem komisi tiap sales waktu itu. Bila satu nota punya beberapa sales, tiap sales mendapat komisinya penuh dan nilai notanya muncul di tiap sales, jadi jumlah kolom Penjualan bisa lebih besar dari omzet. Retur dan pembatalan mengurangi komisi di tanggal kejadiannya. Komisi dijurnal sebagai beban yang langsung mengurangi kas; nota dari sebelum 16 Desember 2026 tidak dijurnal.";

const commission = sqlReport({
  slug: "komisi",
  title: "Laporan Komisi Sales",
  description: "Nilai penjualan dan komisi tiap sales, sudah dikurangi retur dan pembatalan.",
  time: "period",
  branch: true,
  unit: "sales",
  filters: [salespersonFilter, saleKindFilter, partyFilter(SELL)],
  columns: [
    { field: "person", header: "Sales" },
    { field: "code", header: "Kode" },
    { field: "docs", header: "Jumlah nota", kind: "qty" },
    money("sold", "Penjualan"),
    money("returned", "Retur"),
    money("share", "Penjualan bersih"),
    money("earned", "Komisi penjualan"),
    money("revoked", "Dikurangi retur"),
    money("commission", "Komisi bersih"),
  ],
  note: `${NOTE_COMMISSION} Klik nama sales untuk melihat notanya.`,
  extra: ["salespersonId"],
  order: sql`t."person", t."id"`,
  row: (r, ctx) => {
    const q = new URLSearchParams({
      ...Object.fromEntries(Object.entries(ctx.values).filter(([, v]) => v)),
      dari: ctx.from,
      sampai: ctx.to,
      cabang: ctx.branches.length > 1 ? "semua" : String(ctx.branches[0]?.id ?? ""),
      sales: String(r.salespersonId),
    });
    return { href: `/laporan/penjualan/komisi-rincian?${q}` };
  },
  query: (ctx) => sql`
    SELECT x."salespersonId"::text AS "id", x."salespersonId", x."person", x."code",
      COALESCE(SUM(x."sign") FILTER (WHERE x."type" <> 'SALES_RETURN'), 0) AS "docs",
      COALESCE(SUM(x."share") FILTER (WHERE x."type" <> 'SALES_RETURN'), 0) AS "sold",
      COALESCE(-SUM(x."share") FILTER (WHERE x."type" = 'SALES_RETURN'), 0) AS "returned", SUM(x."share") AS "share",
      COALESCE(SUM(x."commission") FILTER (WHERE x."type" <> 'SALES_RETURN'), 0) AS "earned",
      COALESCE(-SUM(x."commission") FILTER (WHERE x."type" = 'SALES_RETURN'), 0) AS "revoked", SUM(x."commission") AS "commission"
    FROM (${commissionLines(ctx)}) x GROUP BY x."salespersonId", x."person", x."code"`,
});

const commissionDetail = sqlReport({
  slug: "komisi-rincian",
  title: "Laporan Komisi Sales per Nota",
  description: "Nota, faktur, dan retur yang membentuk komisi tiap sales.",
  time: "period",
  branch: true,
  filters: [numberFilter, salespersonFilter, saleKindFilter, partyFilter(SELL)],
  columns: [
    { field: "number", header: "Nomor" },
    { field: "day", header: "Tanggal", kind: "date" },
    { field: "branch", header: "Cabang", multi: true },
    { field: "kind", header: "Jenis" },
    { field: "party", header: "Pelanggan" },
    { field: "person", header: "Sales" },
    { field: "net", header: "Nilai nota (Rp)", kind: "money" },
    { field: "system", header: "Sistem komisi" },
    money("share", "Dihitung untuk sales"),
    money("commission", "Komisi"),
    { field: "note", header: "Keterangan" },
  ],
  note: `${NOTE_COMMISSION} ${NOTE_VOID}`,
  extra: EXTRA,
  order: sql`t."at", t."docId", t."sign" DESC, t."position"`,
  row: docRow(SELL),
  query: commissionLines,
});

// ---------- PEMBAYARAN NONTUNAI ----------

export const CARDS: PayMethod[] = ["DEBIT_CARD", "CREDIT_CARD"];
const NON_CASH: PayMethod[] = [...CARDS, "QRIS", "TRANSFER", "EMONEY", "GIRO"];
/**
 * Saat sebuah pembayaran masuk buku besar. BG dan cek baru dihitung saat cair, supaya laporan sama dengan akun hutang dan piutang;
 * yang belum cair (kosong) tidak pernah lolos perbandingan tanggal.
 */
export const PAID_AT = sql`(CASE WHEN y."method" = 'GIRO' THEN y."clearedAt" ELSE y."date" END)`;
const methodFilter: Filter = {
  type: "select",
  name: "cara",
  label: "Cara bayar",
  all: "Kartu debit dan kredit",
  options: [
    ...NON_CASH.map((m) => ({ value: m, label: METHOD_LABEL[m] })),
    { value: "NONTUNAI", label: "Semua nontunai" },
  ],
};
export const bankFilter: Filter = {
  type: "select",
  name: "bank",
  label: "Bank",
  all: "Semua bank",
  options: async (db) =>
    (await db.bank.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } })).map((b) => ({
      value: String(b.id),
      label: b.name,
    })),
};
/** Nama cara bayar dari kolom y."method". */
export const methodLabel = sql`CASE y."method" ${Prisma.join(
  Object.entries(METHOD_LABEL).map(([m, label]) => sql`WHEN ${m}::"PayMethod" THEN ${label}::text`),
  " ",
)} END`;

/** Satu baris per pembayaran penjualan dengan cara bayar itu; saringannya bank, produk e-money, nomor, dan pelanggan. */
export const nonCashLines = ({ values: v, ...ctx }: ReportCtx, methods: string[]) => sql`
      SELECT x.*, x."received" - x."returned" AS "net" FROM (
        SELECT y."id"::text AS "id", y."id" AS "payId", ${PAID_AT} AS "at", y."number", b."name" AS "branch", y."branchId", f."docId", f."type",
          CASE y."direction" WHEN 'IN' THEN 1 ELSE -1 END AS "sign",
          CASE WHEN f."settled" THEN COALESCE(y."reversesId", y."id") END AS "settlementId",
          CASE f."type" WHEN 'POS_SALE' THEN ${localText(sql`y."date"`, true)} ELSE ${localText(PAID_AT)} END AS "day",
          CASE WHEN f."settled" THEN CASE y."direction" WHEN 'IN' THEN 'Pelunasan piutang' ELSE 'Batal pelunasan' END
            ELSE CASE f."type" || ':' || y."direction"
              WHEN 'POS_SALE:IN' THEN 'Kasir' WHEN 'POS_SALE:OUT' THEN 'Batal nota kasir' WHEN 'SALE:IN' THEN 'Faktur' WHEN 'SALE:OUT' THEN 'Batal faktur'
              WHEN 'SALES_ORDER:IN' THEN 'DP pesanan' WHEN 'SALES_ORDER:OUT' THEN 'Pengembalian DP'
              WHEN 'SALES_RETURN:OUT' THEN 'Retur' WHEN 'SALES_RETURN:IN' THEN 'Batal retur' END END AS "kind",
          f."first" || CASE WHEN f."n" > 1 THEN ' dan ' || (f."n" - 1) || ' faktur lain' ELSE '' END AS "docs",
          COALESCE(p."name", 'Umum') AS "party", ${methodLabel} AS "method", COALESCE(k."name", m."name") AS "bank", y."reference", u."username",
          CASE y."direction" WHEN 'IN' THEN y."amount" ELSE 0 END AS "received", CASE y."direction" WHEN 'OUT' THEN y."amount" ELSE 0 END AS "returned"
        FROM ${branchTable(ctx)} JOIN "Payment" y ON y."branchId" = b."id" AND ${PAID_AT} >= b."from" AND ${PAID_AT} < b."until"
          CROSS JOIN LATERAL (
            SELECT COUNT(*) AS "n", MIN(d."id") AS "docId", (array_agg(d."number" ORDER BY d."id"))[1] AS "first", string_agg(d."number", ' ') AS "all",
              (array_agg(d."type"::text ORDER BY d."id"))[1] AS "type", MIN(d."customerId") AS "customerId",
              -- uang milik dokumennya bernomor "<nomor dokumen>-...", pelunasan punya nomor sendiri
              NOT bool_or(starts_with(y."number", d."number" || '-')) AS "settled"
            FROM "PaymentAllocation" a JOIN "Document" d ON d."id" = a."documentId" WHERE a."paymentId" = y."id"
          ) f
          LEFT JOIN "Customer" p ON p."id" = f."customerId" LEFT JOIN "Bank" k ON k."id" = y."bankId"
          LEFT JOIN "EMoneyProduct" m ON m."id" = y."eMoneyId" JOIN "User" u ON u."id" = y."userId"
        WHERE y."method" = ANY(${methods}::"PayMethod"[])
          AND f."type" IN ('POS_SALE', 'SALE', 'SALES_ORDER', 'SALES_RETURN', 'OPENING_RECEIVABLE')
          ${v.bank ? sql`AND y."bankId" = ${Number(v.bank)}` : none}
          ${v.produk ? sql`AND y."eMoneyId" = ${Number(v.produk)}` : none}
          ${contains(v.nomor ?? "", sql`y."number"`, sql`f."all"`, sql`y."reference"`)} ${contains(v.pihak ?? "", sql`p."code"`, sql`p."name"`)}
      ) x`;

const cards = sqlReport({
  slug: "pembayaran-kartu",
  title: "Laporan Pembayaran dengan Kartu",
  description:
    "Uang kartu dari kasir, faktur, DP, dan pelunasan piutang. QRIS, transfer, e-money, dan BG/cek lewat saringan.",
  time: "period",
  branch: true,
  unit: "pembayaran",
  filters: [
    methodFilter,
    bankFilter,
    { type: "text", name: "nomor", label: "Nomor atau referensi" },
    partyFilter(SELL),
  ],
  columns: [
    { field: "number", header: "Nomor pembayaran" },
    { field: "day", header: "Tanggal", kind: "date" },
    { field: "branch", header: "Cabang", multi: true },
    { field: "kind", header: "Asal" },
    { field: "method", header: "Cara bayar" },
    { field: "bank", header: "Bank / produk" },
    money("received", "Diterima"),
    money("returned", "Dikembalikan"),
    money("net", "Bersih"),
    { field: "docs", header: "Dokumen" },
    { field: "party", header: "Pelanggan" },
    { field: "reference", header: "Referensi" },
    { field: "username", header: "Pengguna" },
  ],
  note: "Menurut tanggal pembayarannya; BG/cek menurut tanggal cairnya, dan yang belum cair tidak dimuat. Pembatalan, retur, dan pengembalian DP masuk kolom Dikembalikan. Biaya bank (MDR) belum dicatat, jadi uang yang masuk rekening bisa lebih kecil.",
  extra: [...EXTRA, "settlementId"],
  order: sql`t."at", t."payId"`,
  row: (r, ctx) =>
    r.settlementId
      ? {
          tone: r.sign === "-1" ? "minus" : undefined,
          href:
            Number(r.branchId) === ctx.active.id && ctx.can("bayarpiutang.view")
              ? `/penjualan/pembayaran/${r.settlementId}`
              : undefined,
        }
      : docRow(SELL)(r, ctx),
  query: (ctx) => {
    const { cara } = ctx.values;
    return nonCashLines(ctx, cara === "NONTUNAI" ? NON_CASH : cara ? [cara] : CARDS);
  },
});

export const SALES_MONEY_REPORTS: ReportDef[] = [commission, commissionDetail, cards];
