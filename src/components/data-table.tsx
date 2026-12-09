import Link from "next/link";
import type { ReactNode } from "react";
import { PAGE_SIZE } from "@/lib/paging";

export type Column<T> = { header: string; cell: (row: T) => ReactNode; className?: string };

export function DataTable<T extends { id: number }>({
  columns, rows, total, current, pages, q, basePath, toolbar,
}: {
  columns: Column<T>[];
  rows: T[];
  total: number;
  current: number;
  pages: number;
  q: string;
  basePath: string;
  toolbar?: ReactNode;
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
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <form action={basePath} method="get" className="flex gap-2">
          <input name="q" defaultValue={q} placeholder="Cari..." aria-label="Cari"
            className="rounded border p-2" />
          <button className="rounded border px-3">Cari</button>
          {q && <Link href={basePath} className="self-center underline">Reset</Link>}
        </form>
        <Link href={printHref} target="_blank" className="rounded border px-3 py-2">Cetak daftar</Link>
        <div className="ml-auto">{toolbar}</div>
      </div>

      <table className="w-full border-collapse text-left">
        <thead>
          <tr className="border-b">
            {columns.map((c) => (
              <th key={c.header} className={`p-2 ${c.className ?? ""}`}>{c.header}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr><td colSpan={columns.length} className="p-4 text-center">Tidak ada data.</td></tr>
          ) : (
            rows.map((r) => (
              <tr key={r.id} className="border-b">
                {columns.map((c) => (
                  <td key={c.header} className={`p-2 ${c.className ?? ""}`}>{c.cell(r)}</td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>

      <div className="flex items-center gap-3">
        <span>Menampilkan {from}–{to} dari {total}</span>
        <div className="ml-auto flex items-center gap-2">
          {current > 1 ? <Link href={href(current - 1)} className="underline">Sebelumnya</Link> : <span>Sebelumnya</span>}
          <span>Halaman {current} dari {pages}</span>
          {current < pages ? <Link href={href(current + 1)} className="underline">Berikutnya</Link> : <span>Berikutnya</span>}
        </div>
      </div>
    </div>
  );
}