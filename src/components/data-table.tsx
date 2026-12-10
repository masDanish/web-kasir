import Link from "next/link";
import type { ReactNode } from "react";
import { PAGE_SIZE } from "@/lib/paging";
import { Search, Printer, ChevronLeft, ChevronRight, RotateCcw, ClipboardList } from "lucide-react";

export type Column<T> = { header: string; cell: (row: T) => ReactNode; className?: string };

export function DataTable<T extends { id: number }>({
  columns, rows, total, current, pages, q, basePath, toolbar, searchable = true, printable = true, paginated = true,
}: {
  columns: Column<T>[];
  rows: T[];
  total: number;
  current: number;
  pages: number;
  q: string;
  basePath: string;
  toolbar?: ReactNode;
  searchable?: boolean;
  printable?: boolean;
  paginated?: boolean;
}) {
  const href = (p: number) => {
    const s = new URLSearchParams();
    if (q) s.set("q", q);
    if (p > 1) s.set("page", String(p));
    const qs = s.toString();
    return qs ? `${basePath}?${qs}` : basePath;
  };
  const printHref = `/cetak${basePath}${q ? `?q=${encodeURIComponent(q)}` : ""}`;
  const from = total === 0 ? 0 : (current - 1) * PAGE_SIZE + 1;
  const to = Math.min(current * PAGE_SIZE, total);

  return (
    <section className="ipos-card ipos-card-body flex flex-col gap-4">
      <div className="ipos-table-toolbar">
        {searchable && <form action={basePath} method="get" className="ipos-table-search">
          <div className="relative">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input name="q" defaultValue={q} placeholder="Cari data..." aria-label="Cari" style={{paddingLeft:36}} />
          </div>
          <button className="ipos-btn ipos-btn-primary" type="submit">Cari</button>
          {q && <Link href={basePath} className="ipos-btn"><RotateCcw size={13}/> Reset</Link>}
        </form>}
        {printable && <Link href={printHref} target="_blank" className="ipos-btn"><Printer size={14}/> Cetak daftar</Link>}
        <div className="ml-auto">{toolbar}</div>
      </div>

      <div className="ipos-table-wrap ipos-table-scroll">
        <table className="ipos-table" aria-label="Daftar data">
          <thead><tr>{columns.map((c) => <th key={c.header} className={`${c.className ?? ""} ${c.header === "Aksi" ? "ipos-table-action-heading" : ""}`}>{c.header}</th>)}</tr></thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={columns.length}>
                <div className="flex flex-col items-center gap-2 py-3">
                  <ClipboardList size={25} className="text-slate-300"/>
                  <span>Belum ada data yang dapat ditampilkan.</span>
                  {q && <Link href={basePath} className="text-blue-700 underline">Hapus pencarian</Link>}
                </div>
              </td></tr>
            ) : rows.map((r) => (
              <tr key={r.id}>{columns.map((c) => <td key={c.header} className={`${c.className ?? ""} ${c.header === "Aksi" ? "ipos-table-action-cell" : ""}`}>{c.cell(r)}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>

      {paginated && <div className="ipos-table-pagination">
        <span>Menampilkan <strong>{from}–{to}</strong> dari <strong>{total.toLocaleString("id-ID")}</strong> data</span>
        <div className="flex items-center gap-2">
          {current > 1 ? <Link href={href(current - 1)} className="inline-flex items-center gap-1"><ChevronLeft size={14}/> Sebelumnya</Link> : <span className="opacity-40 inline-flex items-center gap-1"><ChevronLeft size={14}/> Sebelumnya</span>}
          <span>Halaman <strong>{current}</strong> dari <strong>{pages}</strong></span>
          {current < pages ? <Link href={href(current + 1)} className="inline-flex items-center gap-1">Berikutnya <ChevronRight size={14}/></Link> : <span className="opacity-40 inline-flex items-center gap-1">Berikutnya <ChevronRight size={14}/></span>}
        </div>
      </div>}
    </section>
  );
}
