import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PrintButton } from "@/components/print-button";

/** Gaya cetak A4: hanya isi .report yang ikut tercetak. */
export const reportCss = `
.report { color: var(--text, #111); }
.report-head { margin-bottom: 12px; }
.report-table { width: 100%; border-collapse: collapse; font-size: 12px; }
.report-table th, .report-table td { border: 1px solid #999; padding: 4px 6px; text-align: left; vertical-align: top; }
.report-table .num { text-align: right; font-variant-numeric: tabular-nums; }
.report-table thead { display: table-header-group; }
.report-table tfoot { display: table-row-group; }
.report-table tr { break-inside: avoid; }
.report-table tfoot td { padding: 4px 6px !important; }
@media print {
  .ipos-sidebar, .ipos-topbar, .ipos-footer, .ipos-page-heading, .no-print { display: none !important; }
  .ipos-shell { display: block !important; }
  .ipos-main, .ipos-content { margin: 0 !important; padding: 0 !important; }
  body { background: #fff !important; color: #000 !important; }
  .report { color: #000 !important; }
  @page { size: A4; margin: 12mm; }
}
`;

export function Report({
  company,
  branchName,
  title,
  filter,
  stamp,
  user,
  header,
  rows,
  truncated,
  backHref,
}: {
  company: { name?: string; address?: string; phone?: string } | null;
  branchName: string;
  title: string;
  filter: string;
  stamp: string;
  user: string;
  header: string[];
  rows: string[][];
  truncated: boolean;
  backHref: string;
}) {
  return (
    <div className="report">
      <style>{reportCss}</style>
      <div className="no-print mb-4 flex items-center gap-3">
        <PrintButton />
        <Link href={backHref} className="ipos-btn">
          <ArrowLeft size={14} /> Kembali
        </Link>
      </div>

      <header className="report-head">
        <div className="text-lg font-bold">{company?.name || "(Nama perusahaan belum diisi)"}</div>
        {(company?.address || company?.phone) && (
          <div className="text-sm">{[company?.address, company?.phone].filter(Boolean).join(" · ")}</div>
        )}
        <h1 className="mt-2 text-xl font-bold">{title}</h1>
        <div className="text-sm">
          Cabang: {branchName}
          {filter ? ` · Pencarian: "${filter}"` : ""} · Dicetak: {stamp} oleh {user}
        </div>
      </header>

      <table className="report-table">
        <thead>
          <tr>
            <th style={{ width: 36 }}>No</th>
            {header.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={header.length + 1}>Tidak ada data.</td>
            </tr>
          ) : (
            rows.map((r, i) => (
              <tr key={i}>
                <td>{i + 1}</td>
                {r.map((c, j) => (
                  <td key={j}>{c}</td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>

      <p className="mt-2 text-sm">
        Total {rows.length} baris{truncated ? ". Hasil dibatasi 5.000 baris, persempit pencarian." : "."}
      </p>
    </div>
  );
}
