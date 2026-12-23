// Tampilan satu laporan: saringan, tabel layar, dan cetakan A4.
import Link from "next/link";
import { ArrowLeft, Download, Printer, RotateCcw, Search } from "lucide-react";
import { ItemImage } from "@/components/item-image";
import { EmptyRow } from "@/components/list-parts";
import { Pager } from "@/components/pager";
import { PrintButton } from "@/components/print-button";
import { reportCss } from "@/components/report";
import { ReportChart } from "@/components/report-chart";
import { waktu } from "@/lib/core/format";
import { LOGO_KEY } from "@/lib/core/appearance";
import { prisma } from "@/lib/core/prisma";
import { readCompany } from "@/lib/pos/receipt";
import { cellText, dayText, isNumber, monthText } from "@/lib/report/format";
import { CSV_ROWS, PRINT_ROWS, SCREEN_ROWS, type ReportResult } from "@/lib/report/run";
import type { Column, ReportDef, Row } from "@/lib/report/types";

import { FilterField, PeriodFields } from "./filters";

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
    const text = r.wide ? r.cells[0] : cellText(r.cells[i], columns[i].kind);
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
              {(r.wide ? columns.slice(0, 1) : columns).map((c, i) => (
                <td
                  key={c.header}
                  colSpan={r.wide ? columns.length : undefined}
                  className={
                    (r.wide ? "report-wide" : cls(c)) ??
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

/** Satu kartu per barang dengan gambarnya, seperti Katalog Bergambar di iPOS. */
function Catalog({ result }: { result: Pick<ReportResult, "columns" | "rows"> }) {
  if (result.rows.length === 0) return <p className="ipos-muted">Tidak ada data untuk saringan ini.</p>;
  return (
    <div className="report-catalog">
      {result.rows.map((r) => (
        <article key={r.id}>
          {r.image && (
            <ItemImage itemId={r.image.itemId} version={r.image.version} name={r.cells[1] ?? ""} size={110} />
          )}
          <dl>
            {result.columns.map((c, i) => (
              <div key={c.header}>
                <dt>{c.header}</dt>
                <dd>{cellText(r.cells[i], c.kind) || "-"}</dd>
              </div>
            ))}
          </dl>
        </article>
      ))}
    </div>
  );
}

function Grand({ list }: { list: ReportResult["summary"]["grand"] }) {
  if (!list) return null;
  return (
    <dl className="report-grand" aria-label="Total keseluruhan">
      <div className="report-grand-title">Total Keseluruhan</div>
      {list.map((g) => (
        <div key={g.label}>
          <dt>{g.label}</dt>
          <dd>{cellText(g.value, g.kind)}</dd>
        </div>
      ))}
    </dl>
  );
}

export async function ReportView({
  path,
  back,
  def,
  kinds,
  result,
  print,
  stamp,
}: {
  path: string;
  kinds: { label: string; href: string; current: boolean }[]; // Jenis Laporan lain di menu yang sama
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
    const company = await readCompany(prisma, ctx.branches.find((b) => b.id === ctx.active.id) ?? ctx.branches[0]);
    const logo = await prisma.appImage.findUnique({ where: { key: LOGO_KEY }, select: { updatedAt: true } });
    const period =
      def.time === "period"
        ? `Periode: ${dayText(ctx.from)} s/d ${dayText(ctx.to)}`
        : def.time === "month"
          ? `Periode: ${monthText(ctx.from)}`
          : def.time === "date" && `Periode sampai: ${dayText(ctx.to)}`;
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
        <header className="report-head report-kop">
          {logo && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`/api/perusahaan/logo?v=${logo.updatedAt.getTime()}`} alt="" />
          )}
          <div className="report-kop-name">
            <h2>{def.title}</h2>
            <div className="font-bold">{company.name || "(Nama perusahaan belum diisi)"}</div>
            {company.address && <div className="whitespace-pre-line">{company.address}</div>}
            {company.phone && <div>{company.phone}</div>}
          </div>
          <div className="report-kop-side">
            {period && <div className="font-bold">{period}</div>}
            {result.labels.map((l) => (
              <div key={l}>{l}</div>
            ))}
            <div>
              Dicetak: {waktu(new Date(), stamp.timezone)} oleh {stamp.username}
            </div>
          </div>
        </header>
        {result.chart && (
          <div className="mb-4">
            <ReportChart chart={result.chart} />
          </div>
        )}
        {def.layout === "catalog" ? <Catalog result={result} /> : <ReportTable def={def} result={result} print />}
        <Grand list={summary.grand} />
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
        <form key={JSON.stringify(query)} className="ipos-report-form" role="search">
          <div className="flex flex-col gap-4 min-w-0">
            <div className="ipos-report-filter">
              <PeriodFields def={def} ctx={ctx} query={query} />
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
                <FilterField key={f.name} filter={f} values={ctx.values} />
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
                    <>
                      <a href={link(`/api${path}`, { format: "xlsx" })} className="ipos-btn" download>
                        <Download size={14} /> Ekspor Excel
                      </a>
                      <a href={link(`/api${path}`)} className="ipos-btn" download>
                        <Download size={14} /> Ekspor CSV
                      </a>
                    </>
                  ) : (
                    <span className="ipos-muted">
                      Persempit saringan untuk ekspor (maksimal {angka(CSV_ROWS)} baris).
                    </span>
                  )}
                </>
              )}
              <span className="ipos-table-count">{count}</span>
            </div>
          </div>
          {kinds.length > 1 && (
            <fieldset className="ipos-report-kinds">
              <legend>Jenis Laporan</legend>
              {/* tombol kirim dengan alamat sendiri, supaya saringan yang sudah diisi ikut terbawa */}
              {kinds.map((k) => (
                <button key={k.href} type="submit" formAction={k.href} aria-current={k.current ? "true" : undefined}>
                  {k.label}
                </button>
              ))}
            </fieldset>
          )}
        </form>
        {result.chart && <ReportChart chart={result.chart} />}
        <div className="ipos-table-wrap ipos-table-scroll">
          {def.layout === "catalog" ? (
            <Catalog result={result} />
          ) : (
            <ReportTable def={def} result={result} print={false} />
          )}
        </div>
        <Grand list={summary.grand} />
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
