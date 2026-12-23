// Laporan akuntansi yang berupa daftar: perkiraan, kas masuk, kas keluar, transfer kas, dan jurnal.
// Dokumen kas yang dibatalkan tampil di tanggal aslinya lalu sebagai baris minus di tanggal batalnya, sama dengan jurnalnya.
import { Prisma, type AccountType, type CashType } from "../../generated/prisma/client";
import { ACCOUNT_TYPE_LABEL } from "../accounting/account-types";
import { journalLabel } from "../accounting/journal-view";
import { branchTable, localText } from "./context";
import { contains, NOTE_VOID, numberFilter } from "./documents";
import { sqlReport, type SqlColumn } from "./sql-report";
import type { Filter, ReportDef } from "./types";

const sql = Prisma.sql;
const none = Prisma.empty;

export const accountFilter: Filter = {
  type: "text",
  name: "akun",
  label: "Perkiraan",
  placeholder: "Kode atau nama perkiraan",
};
const noteFilter: Filter = { type: "text", name: "ket", label: "Keterangan" };
const BRANCH: SqlColumn = { field: "branch", header: "Cabang", multi: true };
const NOTE: SqlColumn = { field: "note", header: "Keterangan" };
const typeLabel = (v: string) => ACCOUNT_TYPE_LABEL[v as AccountType];

export const accountList = sqlReport({
  slug: "perkiraan",
  title: "Daftar Perkiraan",
  description: "Semua akun beserta tipe dan induknya.",
  time: "none",
  branch: false,
  unit: "perkiraan",
  filters: [
    accountFilter,
    {
      type: "select",
      name: "tipe",
      label: "Tipe",
      all: "Semua tipe",
      options: Object.entries(ACCOUNT_TYPE_LABEL).map(([value, label]) => ({ value, label })),
    },
    {
      type: "select",
      name: "status",
      label: "Status",
      all: "Semua status",
      options: [
        { value: "aktif", label: "Aktif" },
        { value: "nonaktif", label: "Nonaktif" },
      ],
    },
  ],
  columns: [
    { field: "code", header: "Kode" },
    { field: "name", header: "Nama" },
    { field: "type", header: "Tipe", label: typeLabel },
    { field: "parent", header: "Induk" },
    { field: "level", header: "Jenis" },
    { field: "cash", header: "Kas/bank" },
    { field: "status", header: "Status" },
  ],
  note: "Saldo tiap perkiraan ada di Neraca Saldo.",
  order: sql`t."code", t."id"`,
  query: ({ values: v }) => sql`
    SELECT a."id"::text AS "id", a."code", a."name", a."type", p."code" || ' ' || p."name" AS "parent",
      CASE WHEN a."isGroup" THEN 'Induk' ELSE 'Detail' END AS "level", CASE WHEN a."isCashBank" THEN 'Ya' ELSE 'Tidak' END AS "cash",
      CASE WHEN a."active" THEN 'Aktif' ELSE 'Nonaktif' END AS "status"
    FROM "Account" a LEFT JOIN "Account" p ON p."id" = a."parentId"
    WHERE TRUE ${contains(v.akun, sql`a."code"`, sql`a."name"`)} ${v.tipe ? sql`AND a."type" = ${v.tipe}::"AccountType"` : none}
      ${v.status ? sql`AND a."active" = ${v.status === "aktif"}` : none}`,
});

export const cashFilter: Filter = {
  type: "select",
  name: "kas",
  label: "Kas/bank",
  all: "Semua kas dan bank",
  options: async (db) =>
    (await db.account.findMany({ where: { isCashBank: true, isGroup: false }, orderBy: { code: "asc" } })).map((a) => ({
      value: String(a.id),
      label: `${a.code} ${a.name}`,
    })),
};

function cash(p: {
  type: CashType;
  slug: string;
  title: string;
  description: string;
  main: string;
  other: string;
  path: string;
  permission: string;
  note: string;
}): ReportDef {
  const transfer = p.type === "TRANSFER";
  return sqlReport({
    slug: p.slug,
    title: p.title,
    description: p.description,
    time: "period",
    branch: true,
    filters: [numberFilter, cashFilter, ...(transfer ? [] : [accountFilter]), noteFilter],
    columns: [
      { field: "number", header: "Nomor" },
      { field: "day", header: "Tanggal", kind: "date" },
      BRANCH,
      { field: "main", header: p.main },
      { field: "other", header: p.other },
      { field: "amount", header: "Jumlah (Rp)", kind: "money", sum: true },
      NOTE,
    ],
    note: `${NOTE_VOID} ${p.note}`,
    extra: ["docId", "branchId", "sign"],
    order: sql`t."at", t."docId", t."sign" DESC, t."lineId"`,
    row: (r, ctx) => ({
      href: Number(r.branchId) === ctx.active.id && ctx.can(p.permission) ? `${p.path}/${r.docId}` : undefined,
      tone: r.sign === "-1" ? "minus" : undefined,
    }),
    query: ({ values: v, ...ctx }) => sql`
      SELECT l."id" || ':' || e."sign" AS "id", l."id" AS "lineId", d."id" AS "docId", d."branchId", e."sign", e."at", b."name" AS "branch", d."number",
        ${localText(sql`e."at"`)} AS "day", m."code" || ' ' || m."name" AS "main", o."code" || ' ' || o."name" AS "other", e."sign" * l."amount" AS "amount",
        CASE WHEN e."sign" = -1 THEN 'Batal: ' || COALESCE(d."voidReason", '-') ELSE d."note" END AS "note"
      FROM ${branchTable(ctx)} JOIN "CashTransaction" d ON d."branchId" = b."id"
        CROSS JOIN LATERAL (VALUES (1, d."date"), (-1, d."voidedAt")) AS e("sign", "at")
        JOIN "CashTransactionLine" l ON l."cashTransactionId" = d."id" JOIN "Account" m ON m."id" = d."accountId" JOIN "Account" o ON o."id" = l."accountId"
      WHERE d."type" = ${p.type}::"CashType" AND d."status" <> 'DRAFT' AND e."at" >= b."from" AND e."at" < b."until"
        ${contains(v.nomor, sql`d."number"`)} ${contains(v.akun ?? "", sql`o."code"`, sql`o."name"`)} ${contains(v.ket, sql`d."note"`)}
        ${v.kas ? sql`AND ${Number(v.kas)} IN (d."accountId", ${transfer ? sql`l."accountId"` : sql`d."accountId"`})` : none}`,
  });
}

const journal = sqlReport({
  slug: "jurnal",
  title: "Laporan Jurnal",
  description: "Semua jurnal beserta baris debit dan kreditnya.",
  time: "period",
  branch: true,
  filters: [
    { type: "text", name: "nomor", label: "Nomor jurnal atau transaksi" },
    {
      type: "select",
      name: "jenis",
      label: "Jenis",
      all: "Semua jenis",
      options: async (db, branches) =>
        (
          await db.journal.groupBy({
            by: ["refType"],
            where: { branchId: { in: branches.map((b) => b.id) } },
            orderBy: { refType: "asc" },
          })
        ).map((t) => ({ value: t.refType, label: journalLabel(t.refType) })),
    },
    accountFilter,
    noteFilter,
  ],
  columns: [
    { field: "number", header: "Nomor jurnal" },
    { field: "day", header: "Tanggal", kind: "date" },
    BRANCH,
    { field: "refType", header: "Jenis", label: journalLabel },
    { field: "refNo", header: "Nomor transaksi" },
    { field: "code", header: "Kode" },
    { field: "account", header: "Perkiraan" },
    { field: "debit", header: "Debit (Rp)", kind: "money", sum: true },
    { field: "credit", header: "Kredit (Rp)", kind: "money", sum: true },
    NOTE,
  ],
  note: "Pembatalan dicatat sebagai jurnal pembalik tersendiri. Bila disaring menurut perkiraan, yang tampil adalah seluruh isi jurnal yang memakainya, jadi debit dan kredit tetap sama.",
  extra: ["journalId", "branchId", "reversal"],
  order: sql`t."at", t."journalId", t."lineId"`,
  row: (r, ctx) => ({
    href: Number(r.branchId) === ctx.active.id && ctx.can("jurnal.view") ? `/jurnal/${r.journalId}` : undefined,
    tone: r.reversal === "true" ? "minus" : undefined,
  }),
  query: ({ values: v, ...ctx }) => sql`
    SELECT l."id"::text AS "id", l."id" AS "lineId", j."id" AS "journalId", j."branchId", j."reversesId" IS NOT NULL AS "reversal", j."date" AS "at", b."name" AS "branch",
      j."number", ${localText(sql`j."date"`)} AS "day", j."refType", j."refNo", a."code", a."name" AS "account", l."debit", l."credit", j."note"
    FROM ${branchTable(ctx)} JOIN "Journal" j ON j."branchId" = b."id" AND j."date" >= b."from" AND j."date" < b."until"
      JOIN "JournalLine" l ON l."journalId" = j."id" JOIN "Account" a ON a."id" = l."accountId"
    WHERE TRUE ${contains(v.nomor, sql`j."number"`, sql`j."refNo"`)} ${contains(v.ket, sql`j."note"`)} ${v.jenis ? sql`AND j."refType" = ${v.jenis}` : none}
      ${
        v.akun
          ? sql`AND EXISTS (SELECT 1 FROM "JournalLine" x JOIN "Account" xa ON xa."id" = x."accountId" WHERE x."journalId" = j."id" ${contains(v.akun, sql`xa."code"`, sql`xa."name"`)})`
          : none
      }`,
});

/** Seharusnya selalu kosong, karena postJournal menolak jurnal yang tidak seimbang. Gunanya membuktikan data tidak diubah di luar aplikasi. */
export const unbalancedJournals = sqlReport({
  slug: "jurnal-tidak-seimbang",
  title: "Analisa Jurnal Tidak Seimbang",
  description: "Jurnal yang jumlah debit dan kreditnya berbeda. Seharusnya selalu kosong.",
  time: "period",
  branch: true,
  unit: "jurnal",
  filters: [],
  columns: [
    { field: "number", header: "Nomor jurnal" },
    { field: "day", header: "Tanggal", kind: "date" },
    BRANCH,
    { field: "refType", header: "Jenis", label: journalLabel },
    { field: "refNo", header: "Nomor transaksi" },
    { field: "debit", header: "Debit (Rp)", kind: "money", sum: true },
    { field: "credit", header: "Kredit (Rp)", kind: "money", sum: true },
    { field: "diff", header: "Selisih (Rp)", kind: "money", sum: true },
    NOTE,
  ],
  note: "Aplikasi menolak menyimpan jurnal yang tidak seimbang, jadi bila ada isinya berarti data pernah diubah di luar aplikasi.",
  extra: ["branchId"],
  order: sql`t."at", t."id"`,
  row: (r, ctx) => ({
    href: Number(r.branchId) === ctx.active.id && ctx.can("jurnal.view") ? `/jurnal/${r.id}` : undefined,
  }),
  query: (ctx) => sql`
    SELECT j."id", j."branchId", j."date" AS "at", b."name" AS "branch", j."number", ${localText(sql`j."date"`)} AS "day", j."refType", j."refNo", j."note",
      s."debit", s."credit", s."debit" - s."credit" AS "diff"
    FROM ${branchTable(ctx)} JOIN "Journal" j ON j."branchId" = b."id" AND j."date" >= b."from" AND j."date" < b."until"
      CROSS JOIN LATERAL (SELECT COALESCE(SUM(l."debit"), 0) AS "debit", COALESCE(SUM(l."credit"), 0) AS "credit" FROM "JournalLine" l WHERE l."journalId" = j."id") s
    WHERE s."debit" <> s."credit"`,
});

export const BOOK_REPORTS: ReportDef[] = [
  unbalancedJournals,
  accountList,
  cash({
    type: "IN",
    slug: "kas-masuk",
    title: "Laporan Kas Masuk",
    description: "Uang masuk di luar penjualan dan pelunasan piutang.",
    main: "Masuk ke",
    other: "Dari perkiraan",
    path: "/kas/masuk",
    permission: "kasmasuk.view",
    note: "Hanya transaksi Kas Masuk. Uang dari penjualan dan pelunasan ada di Buku Besar akun kasnya.",
  }),
  cash({
    type: "OUT",
    slug: "kas-keluar",
    title: "Laporan Kas Keluar",
    description: "Uang keluar di luar pembelian dan pembayaran hutang.",
    main: "Keluar dari",
    other: "Untuk perkiraan",
    path: "/kas/keluar",
    permission: "kaskeluar.view",
    note: "Hanya transaksi Kas Keluar. Uang untuk pembelian dan pembayaran hutang ada di Buku Besar akun kasnya.",
  }),
  cash({
    type: "TRANSFER",
    slug: "kas-transfer",
    title: "Laporan Transfer Kas",
    description: "Perpindahan uang antar kas dan bank.",
    main: "Dari",
    other: "Ke",
    path: "/kas/transfer",
    permission: "kastransfer.view",
    note: "Saringan kas/bank mencakup kas asal dan tujuan.",
  }),
  journal,
];
