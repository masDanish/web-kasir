// Laporan dari satu query: jumlah baris, total, dan isi halaman dihitung database dari query yang sama.
import { Prisma } from "../../generated/prisma/client";
import type { Column, Db, Kind, ReportCtx, ReportDef, Row } from "./types";

const sql = Prisma.sql;
const name = (field: string) => Prisma.raw(`"${field}"`); // hanya dipakai untuk nama kolom yang tertulis di kode

/** field = nama kolom hasil query; sum = dijumlahkan di baris total; total = rumus baris total selain penjumlahan; label = teks pengganti kode; text = isi sel dari seluruh baris. */
export type SqlColumn = Column & {
  field: string;
  sum?: boolean;
  total?: Prisma.Sql;
  label?: (v: string) => string;
  text?: (r: Raw) => string | null;
};
export type Raw = Record<string, string | number | null>;

/**
 * Pengelompokan seperti cetakan iPOS: judul di atas kelompok, jumlah kolom `sum` di bawahnya. Jumlahnya dihitung database untuk seluruh
 * kelompok, jadi tetap benar walau kelompoknya terpotong halaman. `order` laporan harus dimulai dengan urutan kelompoknya.
 */
export type GroupLevel = {
  key: string; // kolom hasil query yang membedakan kelompok
  head: (r: Raw) => string;
  foot?: string | null; // sebutan baris jumlah, bawaan "Sub Total"; null = tanpa jumlah
  note?: (r: Raw) => string; // baris tambahan di bawah jumlah
  row?: boolean; // judul memakai tautan barisnya (rincian dokumen)
};

export function sqlReport(
  p: Omit<ReportDef, "columns" | "summary" | "rows"> & {
    columns: SqlColumn[];
    /** SELECT yang menghasilkan "id" (teks, unik), semua `field`, dan kolom tambahan untuk `row`. Angka tidak perlu diubah ke teks. */
    query: (ctx: ReportCtx) => Prisma.Sql;
    order: Prisma.Sql | ((ctx: ReportCtx) => Prisma.Sql); // harus pasti urutannya, supaya halaman tidak tumpang tindih
    row?: (r: Raw, ctx: ReportCtx) => Partial<Row>;
    extra?: string[]; // kolom tambahan yang dibaca `row`, `groups`, dan `text`
    groups?: GroupLevel[]; // terluar dulu
    grand?: { label: string; value: Prisma.Sql; kind?: Kind }[]; // isi kotak Total Keseluruhan
  },
): ReportDef {
  const { columns, query, order, row, extra = [], groups = [], grand = [], ...rest } = p;
  const sums = columns.filter((c) => c.sum || c.total);
  const summed = columns.filter((c) => c.sum);
  const fields = [...new Set([...columns.map((c) => c.field), ...extra])];
  const texts = fields.map((f) => sql`t.${name(f)}::text AS ${name(f)}`);
  /** Nomor urut baris di kelompoknya, isi kelompok, dan jumlah kolomnya. */
  const windows = (by: Prisma.Sql) =>
    groups.flatMap((_, i) => {
      const part = Prisma.join(groups.slice(0, i + 1).map((g) => sql`t.${name(g.key)}`));
      return [
        sql`ROW_NUMBER() OVER (PARTITION BY ${part} ORDER BY ${by})::int AS ${name(`_rn${i}`)}`,
        sql`COUNT(*) OVER (PARTITION BY ${part})::int AS ${name(`_n${i}`)}`,
        ...summed.map(
          (c) => sql`(SUM(t.${name(c.field)}) OVER (PARTITION BY ${part}))::text AS ${name(`_s${i}_${c.field}`)}`,
        ),
      ];
    });
  const wide = (id: string, text: string, more: Partial<Row>): Row => ({
    id,
    cells: columns.map((_, i) => (i === 0 ? text : null)),
    wide: true,
    made: true,
    ...more,
  });
  /** Menyisipkan judul dan jumlah kelompok di antara baris satu halaman. */
  const withGroups = (raws: Raw[], rows: Row[]): Row[] =>
    rows.flatMap((r, n) => {
      const raw = raws[n];
      const out: Row[] = [];
      groups.forEach((g, i) => {
        const begins = raw[`_rn${i}`] === 1;
        if (begins || n === 0)
          out.push(
            wide(`H${i}:${r.id}`, `${g.head(raw)}${begins ? "" : " (lanjutan)"}`, {
              tone: "head",
              level: i,
              ...(g.row && { href: r.href }),
            }),
          );
      });
      out.push({ ...r, level: r.level ?? groups.length, ...(groups.some((g) => g.row) && { href: undefined }) });
      groups
        .map((g, i) => ({ g, i }))
        .reverse()
        .forEach(({ g, i }) => {
          if (raw[`_rn${i}`] !== raw[`_n${i}`]) return;
          if (g.foot !== null)
            out.push({
              id: `F${i}:${r.id}`,
              cells: columns.map((c, k) =>
                k === 0 ? (g.foot ?? "Sub Total") : c.sum ? (raw[`_s${i}_${c.field}`] as string | null) : null,
              ),
              tone: "total",
              level: i,
              made: true,
            });
          if (g.note) out.push(wide(`N${i}:${r.id}`, g.note(raw), { level: i }));
        });
      return out;
    });
  return {
    ...rest,
    columns: columns.map(({ header, kind, multi }) => ({ header, kind, multi })),
    summary: async (db: Db, ctx) => {
      const totals = sums.map(
        (c) => sql`, (${c.total ?? sql`COALESCE(SUM(t.${name(c.field)}), 0)`})::text AS ${name(c.field)}`,
      );
      const [r] = await db.$queryRaw<Raw[]>`
        SELECT COUNT(*)::int AS "n" ${totals.length ? Prisma.join(totals, " ") : Prisma.empty}
          ${
            grand.length
              ? Prisma.join(
                  grand.map((g, i) => sql`, COALESCE(${g.value}, 0)::text AS ${name(`_g${i}`)}`),
                  " ",
                )
              : Prisma.empty
          }
        FROM (${query(ctx)}) t`;
      return {
        n: r.n as number,
        totals: sums.length ? columns.map((c) => (sums.includes(c) ? (r[c.field] as string | null) : null)) : undefined,
        ...(grand.length && {
          grand: grand.map((g, i) => ({ label: g.label, value: r[`_g${i}`] as string, kind: g.kind ?? "money" })),
        }),
      };
    },
    rows: async (db: Db, ctx, page) => {
      const by = typeof order === "function" ? order(ctx) : order;
      const raws = await db.$queryRaw<Raw[]>`
        SELECT t."id", ${Prisma.join([...texts, ...windows(by)])} FROM (${query(ctx)}) t ORDER BY ${by} LIMIT ${page.take} OFFSET ${page.skip}`;
      const rows = raws.map((r) => ({
        id: String(r.id),
        cells: columns.map((c) => {
          if (c.text) return c.text(r);
          const v = r[c.field] as string | null;
          return v !== null && c.label ? c.label(v) : v;
        }),
        ...row?.(r, ctx),
      }));
      return groups.length ? withGroups(raws, rows) : rows;
    },
  };
}
