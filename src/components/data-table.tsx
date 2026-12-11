import Link from "next/link";
import type { ReactNode } from "react";
import { PAGE_SIZE } from "@/lib/paging";
import { PageIntro } from "@/components/page-intro";
import { Search, Printer, ChevronLeft, ChevronRight, RotateCcw, ClipboardList } from "lucide-react";

export type Column<T> = { header: string; cell: (row: T) => ReactNode; className?: string };

type Row = { id: number };

function Grid<T extends Row>({ columns, rows, empty, resetHref }: {
  columns: Column<T>[];
  rows: T[];
  empty: string;
  resetHref?: string;
}) {
  return (
    <div className="ipos-table-wrap ipos-table-scroll">
      <table className="ipos-table" aria-label="Daftar data">
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.header} className={`${c.className ?? ""} ${c.header === "Aksi" ? "ipos-table-action-heading" : ""}`}>{c.header}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length}>
                <div className="ipos-empty">
                  <ClipboardList size={25} />
                  <span>{empty}</span>
                  {resetHref && <Link href={resetHref} className="ipos-link">Hapus pencarian</Link>}
                </div>
              </td>
            </tr>
          ) : rows.map((r) => (
            <tr key={r.id}>
              {columns.map((c) => (
                <td key={c.header} className={`${c.className ?? ""} ${c.header === "Aksi" ? "ipos-table-action-cell" : ""}`}>{c.cell(r)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Tabel tanpa pencarian dan halaman, untuk daftar kecil di halaman turunan (satuan, harga, komponen, dst.). */
export function TableCard<T extends Row>({ title, note, action, notice, columns, rows, empty = "Belum ada data yang dapat ditampilkan." }: {
  title?: string;
  note?: ReactNode;
  action?: ReactNode;
  notice?: ReactNode;
  columns: Column<T>[];
  rows: T[];
  empty?: string;
}) {
  return (
    <section className="ipos-card ipos-card-body flex flex-col gap-4">
      {(title || action) && (
        <div className="ipos-table-heading">
          <div>
            {title && <h2>{title}</h2>}
            {note && <p>{note}</p>}
          </div>
          {action}
        </div>
      )}
      {notice}
      <Grid columns={columns} rows={rows} empty={empty} />
    </section>
  );
}

export function DataTable<T extends Row>({
  columns, rows, total, current, pages, q, basePath, toolbar, title, note, action, searchable = true, printable = true, paginated = true,
}: {
  columns: Column<T>[];
  rows: T[];
  total: number;
  current: number;
  pages: number;
  q: string;
  basePath: string;
  /** isi bagian kanan toolbar; bila kosong tampil jumlah data */
  toolbar?: ReactNode;
  /** kartu pembuka di atas tabel (judul, keterangan, aksi utama) */
  title?: string;
  note?: ReactNode;
  action?: ReactNode;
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
  const hasToolbar = searchable || printable || toolbar !== undefined || paginated;

  return (
    <div className="flex flex-col gap-5">
      {(title || action) && <PageIntro title={title ?? ""} note={note} action={action} />}
      <section className="ipos-card ipos-card-body flex flex-col gap-4">
        {hasToolbar && (
          <div className="ipos-table-toolbar">
            {searchable && (
              <form action={basePath} method="get" className="ipos-table-search">
                <div className="relative">
                  <Search size={15} className="ipos-search-icon" />
                  <input name="q" defaultValue={q} placeholder="Cari data..." aria-label="Cari" style={{ paddingLeft: 36 }} />
                </div>
                <button className="ipos-btn ipos-btn-primary" type="submit">Cari</button>
                {q && <Link href={basePath} className="ipos-btn"><RotateCcw size={13} /> Reset</Link>}
              </form>
            )}
            {printable && <Link href={printHref} target="_blank" className="ipos-btn"><Printer size={14} /> Cetak daftar</Link>}
            <div className="ml-auto">
              {toolbar ?? <span className="ipos-table-count">{total.toLocaleString("id-ID")} data</span>}
            </div>
          </div>
        )}

        <Grid columns={columns} rows={rows} empty="Belum ada data yang dapat ditampilkan." resetHref={q ? basePath : undefined} />

        {paginated && (
          <div className="ipos-table-pagination">
            <span>Menampilkan <strong>{from}–{to}</strong> dari <strong>{total.toLocaleString("id-ID")}</strong> data</span>
            <div className="flex items-center gap-2">
              {current > 1 ? <Link href={href(current - 1)} className="inline-flex items-center gap-1"><ChevronLeft size={14} /> Sebelumnya</Link> : <span className="opacity-40 inline-flex items-center gap-1"><ChevronLeft size={14} /> Sebelumnya</span>}
              <span>Halaman <strong>{current}</strong> dari <strong>{pages}</strong></span>
              {current < pages ? <Link href={href(current + 1)} className="inline-flex items-center gap-1">Berikutnya <ChevronRight size={14} /></Link> : <span className="opacity-40 inline-flex items-center gap-1">Berikutnya <ChevronRight size={14} /></span>}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
