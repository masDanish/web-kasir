// Menjalankan laporan untuk layar, cetakan, dan CSV. Jumlah baris, total, dan isi dibaca dari satu keadaan database yang sama.
import { Prisma } from "../../generated/prisma/client";
import { prisma } from "../core/prisma";
import { readReport, type RawParams, type ReadReport, type ReportUser } from "./context";
import { cellText } from "./format";
import type { Chart, Column, ReportDef, Row, Summary } from "./types";

export const SCREEN_ROWS = 50;
export const PRINT_ROWS = 5000;
export const CSV_ROWS = 50_000;
export const CHART_POINTS = 400;

export type ReportResult = ReadReport & {
  columns: Column[]; // kolom cabang sudah dibuang bila hanya satu cabang; isi baris dan total searah dengan ini
  summary: Summary;
  rows: Row[];
  chart: Chart | null;
  current: number;
  pages: number;
};

export function runReport(
  user: ReportUser,
  active: { id: number; timezone: string },
  def: ReportDef,
  raw: RawParams,
  mode: "screen" | "print" | "csv",
  page = 1,
): Promise<ReportResult> {
  return prisma.$transaction(
    async (tx) => {
      const read = await readReport(tx, user, active, def, raw, new Date());
      const summary = await def.summary(tx, read.ctx);
      const size = { screen: SCREEN_ROWS, print: PRINT_ROWS, csv: CSV_ROWS }[mode];
      const pages = mode === "screen" ? Math.max(1, Math.ceil(summary.n / size)) : 1;
      const current = Math.min(page, pages);
      // CSV yang melebihi batas ditolak pemanggil, jadi isinya tidak perlu dibaca
      const skip = mode === "csv" && summary.n > CSV_ROWS;
      const rows = skip ? [] : await def.rows(tx, read.ctx, { skip: (current - 1) * size, take: size });
      let chart: Chart | null = null;
      if (def.chart && mode !== "csv" && summary.n > 0) {
        const spec = def.chart(read.ctx.values);
        const [label, value] = [spec.label, spec.value].map((h) => def.columns.findIndex((c) => c.header === h));
        // grafik memuat semua baris, bukan hanya halaman yang tampil
        const all = summary.n <= rows.length ? rows : await def.rows(tx, read.ctx, { skip: 0, take: CHART_POINTS });
        chart = {
          form: spec.form,
          title: spec.value,
          kind: def.columns[value].kind,
          points: all.slice(0, CHART_POINTS).map((r) => ({
            label: cellText(r.cells[label], def.columns[label].kind),
            value: r.cells[value] ?? "0",
          })),
        };
      }
      const shown = def.columns.flatMap((c, i) => (c.multi && read.ctx.branches.length < 2 ? [] : [i]));
      const pick = <T>(cells: T[]) => shown.map((i) => cells[i]);
      return {
        ...read,
        columns: pick(def.columns),
        summary: { n: summary.n, totals: summary.totals && pick(summary.totals), grand: summary.grand },
        rows: rows.map((r) => ({ ...r, cells: pick(r.cells) })),
        chart,
        current,
        pages,
      };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 60_000, maxWait: 10_000 },
  );
}
