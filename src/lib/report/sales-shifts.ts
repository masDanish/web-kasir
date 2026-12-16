// Laporan shift kasir: satu baris per shift. Rumusnya sama dengan shiftSummary (src/lib/pos/shift.ts).
import { Prisma } from "../../generated/prisma/client";
import { branchTable, localText } from "./context";
import { sqlReport, type SqlColumn } from "./sql-report";
import type { Filter, ReportDef } from "./types";

const sql = Prisma.sql;
const none = Prisma.empty;
const money = (field: string, header: string): SqlColumn => ({
  field,
  header: `${header} (Rp)`,
  kind: "money",
  sum: true,
});

/** Pengguna yang pernah membuka shift di cabang itu. */
const cashierFilter: Filter = {
  type: "select",
  name: "pengguna",
  label: "Kasir",
  all: "Semua kasir",
  options: async (db, branches) =>
    (
      await db.user.findMany({
        where: { shifts: { some: { branchId: { in: branches.map((b) => b.id) } } } },
        select: { id: true, username: true },
        orderBy: { username: "asc" },
      })
    ).map((u) => ({ value: String(u.id), label: u.username })),
};

export const shiftReport: ReportDef = sqlReport({
  slug: "shift-kasir",
  title: "Laporan Kasir per Shift",
  description: "Penjualan, uang tunai, dan selisih laci tiap shift kasir.",
  time: "period",
  branch: true,
  unit: "shift",
  filters: [
    cashierFilter,
    {
      type: "select",
      name: "keadaan",
      label: "Keadaan",
      all: "Semua shift",
      options: [
        { value: "buka", label: "Masih terbuka" },
        { value: "tutup", label: "Sudah ditutup" },
        { value: "selisih", label: "Ditutup dengan selisih" },
      ],
    },
  ],
  columns: [
    { field: "opened", header: "Dibuka", kind: "date" },
    { field: "closed", header: "Ditutup", kind: "date" },
    { field: "branch", header: "Cabang", multi: true },
    { field: "username", header: "Kasir" },
    { field: "docs", header: "Nota", kind: "qty", sum: true },
    { field: "voided", header: "Batal", kind: "qty", sum: true },
    money("sold", "Penjualan"),
    money("cash", "Tunai"),
    money("other", "Nontunai dan poin"),
    money("opening", "Modal awal"),
    money("drawerIn", "Kas masuk"),
    money("drawerOut", "Kas keluar"),
    money("expected", "Kas seharusnya"),
    money("counted", "Uang fisik"),
    money("difference", "Selisih"),
    { field: "note", header: "Catatan" },
  ],
  note: "Menurut tanggal shift dibuka. Penjualan menghitung nota yang tidak dibatalkan. Tunai dan nontunai dicatat di shift yang menerima atau mengembalikan uangnya, jadi nota yang dibatalkan di shift lain mengurangi uang di shift itu. Uang fisik dan selisih kosong selama shift masih terbuka.",
  extra: ["branchId"],
  order: sql`t."openedAt", t."shiftId"`,
  row: (r, ctx) => ({
    tone: Number(r.difference) < 0 ? "minus" : undefined,
    href: Number(r.branchId) === ctx.active.id && ctx.can("kasir.delete") ? `/kasir/shift/${r.id}` : undefined,
  }),
  query: ({ values: v, ...ctx }) => sql`
    SELECT x.*, x."counted" - x."expected" AS "difference" FROM (
      SELECT h."id"::text AS "id", h."id" AS "shiftId", h."openedAt", h."branchId", h."userId", b."name" AS "branch", u."username",
        ${localText(sql`h."openedAt"`, true)} AS "opened", ${localText(sql`h."closedAt"`, true)} AS "closed", h."closingNote" AS "note",
        d."docs", d."voided", d."sold", p."cash", p."other", h."openingCash" AS "opening", e."in" AS "drawerIn", e."out" AS "drawerOut",
        COALESCE(h."expectedCash", h."openingCash" + p."cash" + e."in" - e."out") AS "expected", h."closingCash" AS "counted"
      FROM ${branchTable(ctx)} JOIN "CashierShift" h ON h."branchId" = b."id" AND h."openedAt" >= b."from" AND h."openedAt" < b."until"
        JOIN "User" u ON u."id" = h."userId"
        CROSS JOIN LATERAL (
          SELECT COUNT(*) FILTER (WHERE "status" = 'POSTED') AS "docs", COUNT(*) FILTER (WHERE "status" = 'VOID') AS "voided",
            COALESCE(SUM("total") FILTER (WHERE "status" = 'POSTED'), 0) AS "sold"
          FROM "Document" WHERE "shiftId" = h."id" AND "type" = 'POS_SALE'
        ) d
        CROSS JOIN LATERAL (
          SELECT COALESCE(SUM(y."net") FILTER (WHERE y."method" = 'CASH'), 0) AS "cash", COALESCE(SUM(y."net") FILTER (WHERE y."method" <> 'CASH'), 0) AS "other"
          FROM (SELECT "method", CASE "direction" WHEN 'IN' THEN "amount" ELSE -"amount" END AS "net" FROM "Payment" WHERE "shiftId" = h."id") y
        ) p
        CROSS JOIN LATERAL (
          SELECT COALESCE(SUM("amount") FILTER (WHERE "amount" > 0), 0) AS "in", COALESCE(-SUM("amount") FILTER (WHERE "amount" < 0), 0) AS "out"
          FROM "CashDrawerEntry" WHERE "shiftId" = h."id"
        ) e
      WHERE TRUE ${v.pengguna ? sql`AND h."userId" = ${Number(v.pengguna)}` : none}
        ${v.keadaan === "buka" ? sql`AND h."closedAt" IS NULL` : v.keadaan ? sql`AND h."closedAt" IS NOT NULL` : none}
        ${v.keadaan === "selisih" ? sql`AND h."closingCash" <> h."expectedCash"` : none}
    ) x`,
});
