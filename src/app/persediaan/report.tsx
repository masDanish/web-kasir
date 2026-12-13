// Kerangka laporan persediaan: saringan, tabel layar dan cetak, serta halaman. Dipakai stok minimum dan mutasi stok.
import Link from "next/link";
import { PrintButton } from "@/components/print-button";
import { reportCss } from "@/components/report";
import { first, PAGE_SIZE, pageInfo, readParams } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";
import { readCompany } from "@/lib/pos/receipt";
import type { StockFilter } from "@/lib/stock/stock-report";
import { waktu } from "../kasir/shift/summary";

type Raw = string | string[] | undefined;
export type ReportSP = Promise<{
  q?: Raw;
  gudang?: Raw;
  jenis?: Raw;
  dari?: Raw;
  sampai?: Raw;
  page?: Raw;
  cetak?: Raw;
}>;
export const PRINT_LIMIT = 5000;
export const jumlah = (v: string) => Number(v).toLocaleString("id-ID", { maximumFractionDigits: 4 });
export const uang = (v: string) => Number(v).toLocaleString("id-ID", { maximumFractionDigits: 2 });

/** Saringan dari alamat halaman. Gudang cabang lain dan jenis yang tidak ada dianggap tidak dipilih. transit: gudang barang dalam perjalanan ikut. */
export async function readFilter(branchId: number, sp: Awaited<ReportSP>, transit: boolean) {
  const [warehouses, categories] = await Promise.all([
    prisma.warehouse.findMany({
      where: { branchId, ...(transit ? {} : { isTransit: false }) },
      select: { id: true, name: true },
      orderBy: [{ isTransit: "asc" }, { id: "asc" }],
    }),
    prisma.category.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  const { q, page } = readParams(sp);
  const warehouse = warehouses.find((w) => String(w.id) === first(sp.gudang));
  const category = categories.find((c) => String(c.id) === first(sp.jenis));
  const filter: StockFilter = { branchId, q, warehouseId: warehouse?.id ?? null, categoryId: category?.id ?? null };
  const query: Record<string, string> = {
    ...(q && { q }),
    ...(warehouse && { gudang: String(warehouse.id) }),
    ...(category && { jenis: String(category.id) }),
  };
  const label = [
    `Gudang: ${warehouse?.name ?? "semua"}`,
    category && `Jenis: ${category.name}`,
    q && `Pencarian: "${q}"`,
  ]
    .filter(Boolean)
    .join(" · ");
  return { filter, query, label, page, print: first(sp.cetak) === "1", warehouses, categories };
}
type Read = Awaited<ReturnType<typeof readFilter>>;

/** Halaman layar 20 baris; cetakan memuat semuanya sampai batas. */
export const pageOf = (total: number, r: Read) =>
  r.print ? { current: 1, pages: 1, skip: 0, take: PRINT_LIMIT } : pageInfo(total, r.page);

type Column = { header: string; num?: boolean };
export async function ReportView({
  path,
  title,
  read,
  query,
  period,
  branch,
  username,
  total,
  pages,
  columns,
  rows,
  foot,
  empty,
  note,
  children,
}: {
  path: string;
  title: string;
  read: Read;
  query: Record<string, string>; // saringan lengkap, dibawa ke halaman lain dan ke cetakan
  period?: string;
  branch: { name: string; timezone: string };
  username: string;
  total: number;
  pages: { current: number; pages: number };
  columns: Column[];
  rows: { id: number; cells: React.ReactNode[] }[];
  foot?: React.ReactNode[]; // isi kolom terakhir; kolom sebelumnya digabung menjadi label total
  empty: string;
  note: string;
  children?: React.ReactNode; // isian saringan tambahan
}) {
  const { print } = read;
  const link = (extra: Record<string, string>) => `${path}?${new URLSearchParams({ ...query, ...extra })}`;
  const table = (
    <table className={print ? "report-table" : "ipos-table"} aria-label={title}>
      <thead>
        <tr>
          {print && <th style={{ width: 36 }}>No</th>}
          {columns.map((c) => (
            <th key={c.header} className={c.num ? (print ? "num" : "text-right") : undefined}>
              {c.header}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.length === 0 ? (
          <tr>
            <td colSpan={columns.length + Number(print)}>{empty}</td>
          </tr>
        ) : (
          rows.map((r, i) => (
            <tr key={r.id}>
              {print && <td>{i + 1}</td>}
              {r.cells.map((c, j) => (
                <td key={j} className={columns[j].num ? "num" : undefined}>
                  {c}
                </td>
              ))}
            </tr>
          ))
        )}
      </tbody>
      {foot && rows.length > 0 && (
        <tfoot>
          <tr>
            <td colSpan={columns.length - foot.length + Number(print)}>
              <b>Total semua barang</b>
            </td>
            {foot.map((c, i) => (
              <td key={i} className="num">
                <b>{c}</b>
              </td>
            ))}
          </tr>
        </tfoot>
      )}
    </table>
  );
  if (print) {
    const company = await readCompany(prisma);
    return (
      <div className="report">
        <style>{reportCss + (columns.length > 8 ? "@media print { @page { size: A4 landscape; } }" : "")}</style>
        <div className="no-print mb-4 flex items-center gap-3">
          <PrintButton />
          <Link href={link({})} className="ipos-link">
            Kembali ke laporan
          </Link>
        </div>
        <header className="report-head">
          <div className="text-lg font-bold">{company.name || "(Nama perusahaan belum diisi)"}</div>
          <h2 className="mt-2 text-xl font-bold">{title}</h2>
          <div className="text-sm">
            Cabang: {branch.name} · {read.label}
            {period && ` · Periode: ${period}`}
          </div>
          <div className="text-sm">
            Dicetak: {waktu(new Date(), branch.timezone)} oleh {username}
          </div>
        </header>
        {table}
        <p className="mt-2 text-sm">
          {total.toLocaleString("id-ID")} barang.
          {total > PRINT_LIMIT &&
            ` Hanya ${PRINT_LIMIT.toLocaleString("id-ID")} barang pertama yang dicetak; persempit saringan.`}{" "}
          {note}
        </p>
      </div>
    );
  }
  return (
    <section className="ipos-card ipos-card-body flex flex-col gap-4">
      {/* key: isian ikut kosong saat Reset ditekan */}
      <form key={JSON.stringify(query)} className="flex flex-col gap-4" role="search">
        <div className="ipos-form-grid">
          <label className="ipos-field">
            <span>Barang</span>
            <input name="q" defaultValue={read.filter.q} maxLength={100} placeholder="Kode atau nama" />
          </label>
          <label className="ipos-field">
            <span>Gudang</span>
            <select name="gudang" defaultValue={read.filter.warehouseId ?? ""}>
              <option value="">Semua gudang</option>
              {read.warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </label>
          <label className="ipos-field">
            <span>Jenis</span>
            <select name="jenis" defaultValue={read.filter.categoryId ?? ""}>
              <option value="">Semua jenis</option>
              {read.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          {children}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className="ipos-btn ipos-btn-primary">
            Tampilkan
          </button>
          <Link href={path} className="ipos-btn">
            Reset
          </Link>
          {total > 0 && (
            <Link href={link({ cetak: "1" })} className="ipos-btn">
              Cetak
            </Link>
          )}
          <span className="ipos-table-count">{total.toLocaleString("id-ID")} barang</span>
        </div>
      </form>
      <div className="ipos-table-wrap ipos-table-scroll">{table}</div>
      <p className="ipos-muted">{note}</p>
      {pages.pages > 1 && (
        <div className="flex items-center gap-3">
          <span>
            Halaman {pages.current} dari {pages.pages} ({PAGE_SIZE} barang per halaman)
          </span>
          {pages.current > 1 && (
            <Link className="ipos-link" href={link({ page: String(pages.current - 1) })}>
              Sebelumnya
            </Link>
          )}
          {pages.current < pages.pages && (
            <Link className="ipos-link" href={link({ page: String(pages.current + 1) })}>
              Berikutnya
            </Link>
          )}
        </div>
      )}
    </section>
  );
}
