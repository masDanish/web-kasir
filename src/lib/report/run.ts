// Menjalankan laporan untuk layar, cetakan, dan CSV. Jumlah baris, total, dan isi dibaca dari satu keadaan database yang sama.
import { Prisma } from "../../generated/prisma/client";
import { prisma } from "../core/prisma";
import { readReport, type RawParams, type ReadReport } from "./context";
import type { Column, ReportDef, Row, Summary } from "./types";

export const SCREEN_ROWS = 50;
export const PRINT_ROWS = 5000;
export const CSV_ROWS = 50_000;

export type ReportResult = ReadReport & {
  columns: Column[]; // kolom cabang sudah dibuang bila hanya satu cabang; isi baris dan total searah dengan ini
  summary: Summary;
  rows: Row[];
  current: number;
  pages: number;
};

export function runReport(
  user: { id: number; permissions: string[] },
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
      const shown = def.columns.flatMap((c, i) => (c.multi && read.ctx.branches.length < 2 ? [] : [i]));
      const pick = <T>(cells: T[]) => shown.map((i) => cells[i]);
      return {
        ...read,
        columns: pick(def.columns),
        summary: { n: summary.n, totals: summary.totals && pick(summary.totals) },
        rows: rows.map((r) => ({ ...r, cells: pick(r.cells) })),
        current,
        pages,
      };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 60_000, maxWait: 10_000 },
  );
}
