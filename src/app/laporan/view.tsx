// Tampilan satu laporan: saringan, tabel layar, dan cetakan A4.
import Link from "next/link";
import { ArrowLeft, Download, Printer, RotateCcw, Search } from "lucide-react";
import { EmptyRow } from "@/components/list-parts";
import { Pager } from "@/components/pager";
import { PrintButton } from "@/components/print-button";
import { reportCss } from "@/components/report";
import { ReportChart } from "@/components/report-chart";
import { waktu } from "@/lib/core/format";
import { prisma } from "@/lib/core/prisma";
import { readCompany } from "@/lib/pos/receipt";
import { cellText, dayText, isNumber } from "@/lib/report/format";
import { CSV_ROWS, PRINT_ROWS, SCREEN_ROWS, type ReportResult } from "@/lib/report/run";
import type { Column, ReportDef, Row } from "@/lib/report/types";

const angka = (n: number) => n.toLocaleString("id-ID");

function ReportTable({
  def,
  result,
  print,
}: {
  def: Pick<ReportDef, "title">;
  result: Pick<ReportResult, "columns" | "rows" | "summary">;
  print: boolean;
}) {
  const { columns } = result;
  const cls = (c: Column) => (isNumber(c.kind) ? "num" : undefined);
  const content = (r: Row, i: number) => {
    const text = cellText(r.cells[i], columns[i].kind);
    if (i === 0 && r.href && !print)
      return (
        <Link href={r.href} className="ipos-link">
          {text}
        </Link>
      );
    return text;
  };
  const { totals } = result.summary;
  return (
    <table className={print ? "report-table" : "ipos-table ipos-report-table"} aria-label={def.title}>
      <thead>
        <tr>
          {columns.map((c) => (
            <th key={c.header} className={isNumber(c.kind) ? (print ? "num" : "text-right") : undefined}>
              {c.header}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {result.rows.length === 0 ? (
          <EmptyRow span={columns.length}>Tidak ada data untuk saringan ini.</EmptyRow>
        ) : (
          result.rows.map((r) => (
            <tr key={r.id} className={r.tone && `report-row-${r.tone}`}>
              {columns.map((c, i) => (
                <td
                  key={c.header}
                  className={
                    cls(c) ??
                    (i > 0 && (r.cells[i]?.length ?? 0) > 10 && c.kind !== "date" ? "ipos-cell-long" : undefined)
                  }
                  style={r.level && i === 0 ? { paddingLeft: 12 + r.level * 18 } : undefined}
                >
                  {content(r, i)}
                </td>
              ))}
            </tr>
          ))
        )}
      </tbody>
      {totals && result.rows.length > 0 && (
        <tfoot>
          <tr>
            {columns.map((c, i) => (
              <td key={c.header} className={cls(c)}>
                <b>{i === 0 ? "Total" : cellText(totals[i], c.kind)}</b>
              </td>
            ))}
          </tr>
        </tfoot>
      )}
    </table>
  );
}

export async function ReportView({
  path,
  back,
  def,
  result,
  print,
  stamp,
}: {
  path: string;
  back: { href: string; label: string };
  def: ReportDef;
  result: ReportResult;
  print: boolean;
  stamp: { username: string; timezone: string };
}) {
  const { ctx, summary, query } = result;
  const link = (base: string, extra: Record<string, string> = {}) => {
    const s = new URLSearchParams({ ...query, ...extra }).toString();
    return s ? `${base}?${s}` : base;
  };
  const count = `${angka(summary.n)} ${def.unit ?? "baris"}`;
  const warning = result.badPeriod && (
    <p className="ipos-danger-text" role="alert">
      Tanggal tidak valid, jadi yang ditampilkan {def.time === "date" ? "posisi hari ini" : "bulan ini"}.
    </p>
  );

  if (print) {
    const company = await readCompany(prisma);
    const period =
      def.time === "period"
        ? `Periode: ${dayText(ctx.from)} sampai ${dayText(ctx.to)}`
        : def.time === "date" && `Per tanggal: ${dayText(ctx.to)}`;
    return (
      <div className="report">
        <style>{reportCss + (result.columns.length > 8 ? "@media print { @page { size: A4 landscape; } }" : "")}</style>
        <div className="no-print mb-4 flex flex-wrap items-center gap-3">
          <PrintButton />
          <Link href={link(path)} className="ipos-link">
            Kembali ke laporan
          </Link>
          {warning}
        </div>
        <header className="report-head">
          <div className="text-lg font-bold">{company.name || "(Nama perusahaan belum diisi)"}</div>
          {(company.address || company.phone) && (
            <div className="text-sm">{[company.address, company.phone].filter(Boolean).join(" · ")}</div>
          )}
          <h2 className="mt-2 text-xl font-bold">{def.title}</h2>
          <div className="text-sm">{[period, ...result.labels].filter(Boolean).join(" · ")}</div>
          <div className="text-sm">
            Dicetak: {waktu(new Date(), stamp.timezone)} oleh {stamp.username}
          </div>
        </header>
        {result.chart && (
          <div className="mb-4">
            <ReportChart chart={result.chart} />
          </div>
        )}
        <ReportTable def={def} result={result} print />
        <p className="mt-2 text-sm">
          {count}.
          {summary.n > PRINT_ROWS &&
            ` Hanya ${angka(PRINT_ROWS)} baris pertama yang dicetak; totalnya tetap untuk semua baris. Persempit saringan atau pakai CSV.`}{" "}
          {def.note}
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <Link href={back.href} className="ipos-back-link">
        <ArrowLeft size={15} /> {back.label}
      </Link>
      <section className="ipos-card ipos-card-body flex flex-col gap-4">
        {warning}
        {/* key: isian ikut kosong saat Reset ditekan */}
        <form key={JSON.stringify(query)} className="flex flex-col gap-4" role="search">
          <div className="ipos-report-filter">
            {def.time === "period" && (
              <label className="ipos-field">
                <span>Dari tanggal</span>
                <input name="dari" type="date" defaultValue={ctx.from} />
              </label>
            )}
            {def.time !== "none" && (
              <label className="ipos-field">
                <span>{def.time === "date" ? "Per tanggal" : "Sampai tanggal"}</span>
                <input name="sampai" type="date" defaultValue={ctx.to} />
              </label>
            )}
            {result.branchChoice && result.branchChoice.choices.length > 1 && (
              <label className="ipos-field">
                <span>Cabang</span>
                <select name="cabang" defaultValue={result.branchChoice.value}>
                  {result.branchChoice.choices.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {result.filters.map((f) => (
              <label key={f.name} className="ipos-field">
                <span>{f.label}</span>
                {f.type === "text" ? (
                  <input name={f.name} defaultValue={f.value} maxLength={100} placeholder={f.placeholder} />
                ) : (
                  <select name={f.name} defaultValue={f.value}>
                    {f.all !== undefined && <option value="">{f.all}</option>}
                    {f.choices.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                )}
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" className="ipos-btn ipos-btn-primary">
              <Search size={14} /> Tampilkan
            </button>
            <Link href={path} className="ipos-btn">
              <RotateCcw size={13} /> Reset
            </Link>
            {summary.n > 0 && (
              <>
                <Link href={link(path, { cetak: "1" })} className="ipos-btn">
                  <Printer size={14} /> Cetak
                </Link>
                {summary.n <= CSV_ROWS ? (
                  <a href={link(`/api${path}`)} className="ipos-btn" download>
                    <Download size={14} /> Ekspor CSV
                  </a>
                ) : (
                  <span className="ipos-muted">
                    Persempit saringan untuk ekspor (maksimal {angka(CSV_ROWS)} baris).
                  </span>
                )}
              </>
            )}
            <span className="ipos-table-count">{count}</span>
          </div>
        </form>
        {result.chart && <ReportChart chart={result.chart} />}
        <div className="ipos-table-wrap ipos-table-scroll">
          <ReportTable def={def} result={result} print={false} />
        </div>
        {def.note && <p className="ipos-muted">{def.note}</p>}
        <Pager
          current={result.current}
          pages={result.pages}
          total={summary.n}
          pageSize={SCREEN_ROWS}
          link={(p) => link(path, { page: String(p) })}
        />
      </section>
    </div>
  );
}
