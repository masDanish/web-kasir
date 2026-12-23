import { apiContext } from "@/lib/core/auth";
import { writeXlsx } from "@/lib/xlsx/write";
import { toCsv } from "@/lib/report/csv";
import { cellText, isNumber } from "@/lib/report/format";
import { findReport } from "@/lib/report/registry";
import { CSV_ROWS, runReport } from "@/lib/report/run";

const text = (message: string, status: number) =>
  new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });

/** Ekspor CSV, atau Excel dengan `?format=xlsx`. Hak akses, cabang, dan saringannya sama dengan halaman laporannya. */
export async function GET(req: Request, { params }: { params: Promise<{ kelompok: string; laporan: string }> }) {
  const { kelompok, laporan } = await params;
  const found = findReport(kelompok, laporan);
  if (!found) return text("Laporan tidak ditemukan.", 404);
  const { group, def } = found;
  const c = await apiContext(group.permission);
  if (!c) return text("Anda tidak punya hak untuk laporan ini.", 403);

  const search = new URL(req.url).searchParams;
  // nama yang berulang (kotak centang) harus tetap lengkap
  const raw = Object.fromEntries([...new Set(search.keys())].map((k) => [k, search.getAll(k)]));
  const { permissions, ledgerAccounts } = c.user.role;
  const r = await runReport({ id: c.user.id, permissions, ledgerAccounts }, c.branch, def, raw, "csv");
  // file yang diam-diam terpotong atau memakai periode lain lebih berbahaya daripada pesan galat
  if (r.badPeriod) return text("Tanggal tidak valid.", 400);
  if (r.summary.n > CSV_ROWS)
    return text(`Terlalu banyak baris (${r.summary.n}). Persempit saringan sampai ${CSV_ROWS} baris.`, 400);

  const time =
    def.time === "period" || def.time === "month" ? [r.ctx.from, r.ctx.to] : def.time === "date" ? [r.ctx.to] : [];
  const name = [def.slug, ...(def.branch && r.ctx.branches.length === 1 ? [r.ctx.branches[0].code] : []), ...time]
    .join("_")
    .replace(/[^\w-]/g, "");
  if (search.get("format") === "xlsx") {
    // tanggal dikirim sebagai teks YYYY-MM-DD, angka sebagai angka
    const columns = r.columns.map((c) => ({
      header: c.header,
      width: isNumber(c.kind) ? 16 : 22,
      number: isNumber(c.kind),
    }));
    const grand = (r.summary.grand ?? []).map((g) => [`Total ${g.label}: ${cellText(g.value, g.kind)}`]);
    const pad = (cells: (string | null)[]) => columns.map((_, i) => cells[i] ?? null);
    const total = r.summary.totals && r.rows.length ? [["Total", ...r.summary.totals.slice(1)]] : [];
    const file = writeXlsx("Laporan", columns, [...r.rows.map((x) => x.cells), ...[...total, ...grand].map(pad)]);
    return new Response(new Uint8Array(file), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${name}.xlsx"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }
  return new Response(
    toCsv(
      r.columns,
      r.rows.map((x) => x.cells),
      r.summary.totals,
    ),
    {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${name}.csv"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}
