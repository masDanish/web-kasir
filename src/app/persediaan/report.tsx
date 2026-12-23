// Kerangka laporan persediaan: saringan, tabel layar dan cetak, serta halaman. Dipakai stok minimum dan mutasi stok.
import Link from "next/link";
import { Printer, RotateCcw, Search } from "lucide-react";
import { EmptyRow } from "@/components/list-parts";
import { Pager } from "@/components/pager";
import { waktu } from "@/lib/core/format";
import { PrintButton } from "@/components/print-button";
import { reportCss } from "@/components/report";
import { first, pageInfo, readParams } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";
import { readCompany } from "@/lib/pos/receipt";
import { STOCK_SORTS, type StockFilter, type StockSort } from "@/lib/stock/stock-report";

type Raw = string | string[] | undefined;
export type ReportSP = Promise<{
  q?: Raw;
  gudang?: Raw;
  jenis?: Raw;
  supplier?: Raw;
  urut?: Raw;
  dari?: Raw;
  sampai?: Raw;
  page?: Raw;
  cetak?: Raw;
}>;
export const PRINT_LIMIT = 5000;
export const jumlah = (v: string) => Number(v).toLocaleString("id-ID", { maximumFractionDigits: 4 });
export const uang = (v: string) => Number(v).toLocaleString("id-ID", { maximumFractionDigits: 2 });

/**
 * Saringan dari alamat halaman. Gudang cabang lain, jenis, supplier, dan urutan yang tidak ada dianggap tidak dipilih.
 * transit: gudang barang dalam perjalanan ikut. sorts: urutan yang boleh dipilih di laporan itu.
 */
export async function readFilter(
  branchId: number,
  sp: Awaited<ReportSP>,
  transit: boolean,
  sorts: StockSort[] = ["nama", "kode"],
) {
  const [warehouses, categories, suppliers] = await Promise.all([
    prisma.warehouse.findMany({
      where: { branchId, ...(transit ? {} : { isTransit: false }) },
      select: { id: true, name: true },
      orderBy: [{ isTransit: "asc" }, { id: "asc" }],
    }),
    prisma.category.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.supplier.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  const { q, page } = readParams(sp);
  const warehouse = warehouses.find((w) => String(w.id) === first(sp.gudang));
  const category = categories.find((c) => String(c.id) === first(sp.jenis));
  const supplier = suppliers.find((s) => String(s.id) === first(sp.supplier));
  const sort = sorts.find((s) => s === first(sp.urut)) ?? "nama";
  const filter: StockFilter = {
    branchId,
    q,
    warehouseId: warehouse?.id ?? null,
    categoryId: category?.id ?? null,
    supplierId: supplier?.id ?? null,
    sort,
  };
  const query: Record<string, string> = {
    ...(q && { q }),
    ...(warehouse && { gudang: String(warehouse.id) }),
    ...(category && { jenis: String(category.id) }),
    ...(supplier && { supplier: String(supplier.id) }),
    ...(sort !== "nama" && { urut: sort }),
  };
  const label = [
    `Gudang: ${warehouse?.name ?? "semua"}`,
    category && `Jenis: ${category.name}`,
    supplier && `Supplier: ${supplier.name}`,
    sort !== "nama" && `Urut: ${STOCK_SORTS[sort]}`,
    q && `Pencarian: "${q}"`,
  ]
    .filter(Boolean)
    .join(" · ");
  return { filter, query, label, page, print: first(sp.cetak) === "1", warehouses, categories, suppliers, sorts };
}
type Read = Awaited<ReturnType<typeof readFilter>>;

/** Halaman layar mengikuti Pengaturan Umum; cetakan memuat semuanya sampai batas. */
export const pageOf = async (total: number, r: Read) =>
  r.print ? { current: 1, pages: 1, skip: 0, take: PRINT_LIMIT } : await pageInfo(total, r.page);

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
  branch: { id: number; name: string; timezone: string };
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
          <EmptyRow span={columns.length + Number(print)}>{empty}</EmptyRow>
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
    const company = await readCompany(prisma, branch);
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
          <label className="ipos-field">
            <span>Supplier</span>
            <select name="supplier" defaultValue={read.filter.supplierId ?? ""}>
              <option value="">Semua supplier</option>
              {read.suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          {children}
          <label className="ipos-field">
            <span>Urutkan</span>
            <select name="urut" defaultValue={read.filter.sort ?? "nama"}>
              {read.sorts.map((s) => (
                <option key={s} value={s}>
                  {STOCK_SORTS[s]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className="ipos-btn ipos-btn-primary">
            <Search size={14} /> Tampilkan
          </button>
          <Link href={path} className="ipos-btn">
            <RotateCcw size={13} /> Reset
          </Link>
          {total > 0 && (
            <Link href={link({ cetak: "1" })} className="ipos-btn">
              <Printer size={14} /> Cetak
            </Link>
          )}
          <span className="ipos-table-count">{total.toLocaleString("id-ID")} barang</span>
        </div>
      </form>
      <div className="ipos-table-wrap ipos-table-scroll">{table}</div>
      <p className="ipos-muted">{note}</p>
      <Pager current={pages.current} pages={pages.pages} total={total} link={(p) => link({ page: String(p) })} />
    </section>
  );
}
