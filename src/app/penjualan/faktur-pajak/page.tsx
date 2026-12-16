import Link from "next/link";
import { Suspense } from "react";
import { Download, RotateCcw, Search } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { EmptyRow } from "@/components/list-parts";
import { Pager } from "@/components/pager";
import { Skeleton } from "@/components/skeleton";
import { can, requirePermission } from "@/lib/core/auth";
import { rp, tanggal } from "@/lib/core/format";
import { pageInfo, readParams } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";
import { loadTaxInvoices, MAX_TAX_ROWS, PER_FILE, readSeller } from "@/lib/sales/tax-invoice";
import { readTaxFilter, type TaxParams } from "./filter";

async function Isi({ searchParams }: { searchParams: Promise<TaxParams> }) {
  const { user, branch } = await requirePermission("fakturpajak.view");
  const sp = await searchParams;
  const { form, filter, query } = readTaxFilter(sp, branch.timezone, new Date());
  const { page } = readParams(sp);
  const warehouses = await prisma.warehouse.findMany({
    where: { branchId: branch.id, isTransit: false },
    select: { id: true, name: true },
    orderBy: { id: "asc" },
  });
  const seller = await readSeller(prisma);
  const all = filter ? await loadTaxInvoices(prisma, branch, filter) : null;
  const total = all?.total ?? 0;
  const info = await pageInfo(total, page);
  const rows = all?.list.slice(info.skip, info.skip + info.take) ?? [];
  const tooMany = total > MAX_TAX_ROWS;
  const bad = all?.list.filter((f) => f.problems.length > 0).length ?? 0;
  const ready = (all?.list.length ?? 0) - bad;
  const parts = Math.ceil(ready / PER_FILE);
  const link = (base: string, extra: Record<string, string>) =>
    `${base}?${new URLSearchParams({ ...query, ...extra })}`;
  const canEdit = can(user.role.permissions, "fakturpajak.update");

  return (
    <section className="ipos-card ipos-card-body flex flex-col gap-4">
      <form key={JSON.stringify(query)} className="flex flex-col gap-4" role="search">
        <div className="ipos-report-filter">
          <label className="ipos-field">
            <span>Dari tanggal</span>
            <input name="dari" type="date" defaultValue={form.dari} />
          </label>
          <label className="ipos-field">
            <span>Sampai tanggal</span>
            <input name="sampai" type="date" defaultValue={form.sampai} />
          </label>
          <label className="ipos-field">
            <span>Nomor faktur</span>
            <input name="nomor" defaultValue={form.nomor} maxLength={100} placeholder="Nomor atau seri pajak" />
          </label>
          <label className="ipos-field">
            <span>Pelanggan</span>
            <input name="pelanggan" defaultValue={form.pelanggan} maxLength={100} placeholder="Kode atau nama" />
          </label>
          <label className="ipos-field">
            <span>Gudang</span>
            <select name="gudang" defaultValue={form.gudang}>
              <option value="">Semua gudang</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </label>
          <label className="ipos-field">
            <span>Asal penjualan</span>
            <select name="macam" defaultValue={form.macam}>
              <option value="">Kasir dan faktur</option>
              <option value="SALE">Faktur</option>
              <option value="POS_SALE">Kasir</option>
            </select>
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className="ipos-btn ipos-btn-primary">
            <Search size={14} /> Tampilkan
          </button>
          <Link href="/penjualan/faktur-pajak" className="ipos-btn">
            <RotateCcw size={13} /> Reset
          </Link>
          {seller &&
            !tooMany &&
            Array.from({ length: parts }, (_, i) => String(i + 1)).map((bagian) => (
              <span key={bagian} className="flex gap-2">
                {(["xml", "csv"] as const).map((format) => (
                  <a
                    key={format}
                    href={link("/api/penjualan/faktur-pajak", { format, bagian })}
                    className="ipos-btn"
                    download
                  >
                    <Download size={14} /> {format === "xml" ? "XML Coretax" : "CSV e-Faktur"}
                    {parts > 1 && ` bagian ${bagian}`}
                  </a>
                ))}
              </span>
            ))}
          <span className="ipos-table-count">{total.toLocaleString("id-ID")} faktur kena pajak</span>
        </div>
      </form>
      {!filter && (
        <p className="ipos-danger-text" role="alert">
          Tanggal tidak valid.
        </p>
      )}
      {!seller && (
        <p className="ipos-danger-text" role="alert">
          NPWP perusahaan belum diisi dengan 15 atau 16 angka, jadi berkas belum bisa dibuat. Isi di menu Data
          Perusahaan.
        </p>
      )}
      {tooMany && (
        <p className="ipos-danger-text" role="alert">
          Terlalu banyak faktur. Persempit periodenya sampai {MAX_TAX_ROWS.toLocaleString("id-ID")} faktur.
        </p>
      )}
      {bad > 0 && (
        <p className="ipos-pos-warn" role="status">
          {bad.toLocaleString("id-ID")} faktur belum bisa diekspor karena datanya belum lengkap, jadi tidak masuk
          berkas. Keterangannya ada di kolom Status.
        </p>
      )}
      <div className="ipos-table-wrap ipos-table-scroll">
        <table className="ipos-table ipos-report-table" aria-label="Faktur pajak keluaran">
          <thead>
            <tr>
              <th>Nomor</th>
              <th>Tanggal</th>
              <th>Pelanggan</th>
              <th>NPWP / dokumen</th>
              <th>Kode</th>
              <th>Nomor faktur pajak</th>
              <th className="text-right">DPP (Rp)</th>
              <th className="text-right">PPN (Rp)</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <EmptyRow span={9} filtered>
                Tidak ada faktur kena pajak untuk saringan ini.
              </EmptyRow>
            ) : (
              rows.map((f) => (
                <tr key={f.id}>
                  <td>
                    {canEdit ? (
                      <Link href={`/penjualan/faktur-pajak/${f.id}`} className="ipos-link">
                        {f.number}
                      </Link>
                    ) : (
                      f.number
                    )}
                  </td>
                  <td>{tanggal(new Date(`${f.day}T00:00:00Z`), "UTC")}</td>
                  <td>{f.buyer.name}</td>
                  <td>{(f.buyer.document === "TIN" ? f.buyer.tin : f.buyer.documentNumber) || "-"}</td>
                  <td>{f.code}</td>
                  <td>{f.taxInvoiceNo ?? "-"}</td>
                  <td className="num">{rp(f.base)}</td>
                  <td className="num">{rp(f.vat)}</td>
                  <td className={f.problems.length ? "ipos-danger-text" : undefined}>
                    {f.problems.length ? f.problems.join("; ") : "Siap"}
                  </td>
                </tr>
              ))
            )}
          </tbody>
          {all && total > 0 && (
            <tfoot>
              <tr>
                <td colSpan={6}>
                  <b>Total</b>
                </td>
                <td className="num">
                  <b>{rp(all.sums.base)}</b>
                </td>
                <td className="num">
                  <b>{rp(all.sums.vat)}</b>
                </td>
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      <p className="ipos-muted">
        Hanya penjualan yang kena pajak dan masih berlaku. Retur tidak ikut; nota returnya dibuat di Coretax. Tarif 11%
        diekspor sebagai 12% atas DPP nilai lain 11/12 (kode 04), tarif 12% sebagai kode 01. Satuan barang selalu
        ditulis &quot;lainnya&quot; (UM.0033).
      </p>
      <Pager
        current={info.current}
        pages={info.pages}
        total={total}
        pageSize={info.take}
        link={(p) => link("/penjualan/faktur-pajak", { page: String(p) })}
      />
    </section>
  );
}

export default function Page({ searchParams }: { searchParams: Promise<TaxParams> }) {
  return (
    <AppShell
      active="/penjualan/faktur-pajak"
      title="Faktur Pajak Keluaran"
      description="Penjualan yang kena PPN, untuk diunggah ke Coretax sebagai XML atau ke e-Faktur sebagai CSV."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
