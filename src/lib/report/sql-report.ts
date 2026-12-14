// Laporan dari satu query: jumlah baris, total, dan isi halaman dihitung database dari query yang sama.
import { Prisma } from "../../generated/prisma/client";
import type { Column, Db, ReportCtx, ReportDef, Row } from "./types";

const sql = Prisma.sql;
const name = (field: string) => Prisma.raw(`"${field}"`); // hanya dipakai untuk nama kolom yang tertulis di kode

/** field = nama kolom hasil query; sum = dijumlahkan di baris total; total = rumus baris total selain penjumlahan; label = teks pengganti kode. */
export type SqlColumn = Column & { field: string; sum?: boolean; total?: Prisma.Sql; label?: (v: string) => string };
type Raw = Record<string, string | number | null>;

export function sqlReport(
  p: Omit<ReportDef, "columns" | "summary" | "rows"> & {
    columns: SqlColumn[];
    /** SELECT yang menghasilkan "id" (teks, unik), semua `field`, dan kolom tambahan untuk `row`. Angka tidak perlu diubah ke teks. */
    query: (ctx: ReportCtx) => Prisma.Sql;
    order: Prisma.Sql | ((ctx: ReportCtx) => Prisma.Sql); // harus pasti urutannya, supaya halaman tidak tumpang tindih
    row?: (r: Raw, ctx: ReportCtx) => Partial<Row>;
    extra?: string[]; // kolom tambahan yang dibaca `row`
  },
): ReportDef {
  const { columns, query, order, row, extra = [], ...rest } = p;
  const sums = columns.filter((c) => c.sum || c.total);
  const texts = [...columns.map((c) => c.field), ...extra].map((f) => sql`t.${name(f)}::text AS ${name(f)}`);
  return {
    ...rest,
    columns: columns.map(({ header, kind, multi }) => ({ header, kind, multi })),
    summary: async (db: Db, ctx) => {
      const totals = sums.map(
        (c) => sql`, (${c.total ?? sql`COALESCE(SUM(t.${name(c.field)}), 0)`})::text AS ${name(c.field)}`,
      );
      const [r] = await db.$queryRaw<Raw[]>`
        SELECT COUNT(*)::int AS "n" ${totals.length ? Prisma.join(totals, " ") : Prisma.empty} FROM (${query(ctx)}) t`;
      return {
        n: r.n as number,
        totals: sums.length ? columns.map((c) => (sums.includes(c) ? (r[c.field] as string | null) : null)) : undefined,
      };
    },
    rows: async (db: Db, ctx, page) => {
      const rows = await db.$queryRaw<Raw[]>`
        SELECT t."id", ${Prisma.join(texts)} FROM (${query(ctx)}) t ORDER BY ${typeof order === "function" ? order(ctx) : order} LIMIT ${page.take} OFFSET ${page.skip}`;
      return rows.map((r) => ({
        id: String(r.id),
        cells: columns.map((c) => {
          const v = r[c.field] as string | null;
          return v !== null && c.label ? c.label(v) : v;
        }),
        ...row?.(r, ctx),
      }));
    },
  };
}
