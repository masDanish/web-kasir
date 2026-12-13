import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { PrintButton } from "@/components/print-button";
import { reportCss } from "@/components/report";
import { Skeleton } from "@/components/skeleton";
import { requirePermission } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";
import { readCompany } from "@/lib/pos/receipt";
import { previewSalesDraft } from "@/lib/sales/sales";
import { salesDepositOf } from "@/lib/sales/sales-order";
import { rp } from "../../../../kasir/shift/summary";
import { DocTotals } from "../../../../pembelian/doc-totals";
import { pageId } from "../../../../pembelian/editor-data";
import { tanggal } from "../../../../pembelian/pesanan/parts";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ jenis?: string | string[] }> };

// Satu dokumen, dua cetakan: pesanan penjualan (bawaan) atau penawaran harga (?jenis=penawaran).
async function Isi({ params, searchParams }: Props) {
  const { branch } = await requirePermission("pesananjual.view");
  const id = pageId((await params).id);
  if (id === null) notFound();
  const offer = (await searchParams).jenis === "penawaran";
  const d = await prisma.document.findFirst({
    where: { id, branchId: branch.id, type: "SALES_ORDER" },
    include: {
      customer: true,
      sales: { include: { salesperson: { select: { name: true } } }, orderBy: { position: "asc" } },
      lines: {
        include: { item: { select: { code: true, name: true } }, itemUnit: { include: { unit: true } } },
        orderBy: { lineNo: "asc" },
      },
    },
  });
  if (!d) notFound();
  const draft = d.status === "DRAFT" ? await previewSalesDraft(prisma, branch.timezone, d) : null;
  const back = (
    <Link href={`/penjualan/pesanan/${d.id}`} className="ipos-link">
      Kembali ke rincian
    </Link>
  );
  // angka lama jangan sampai terkirim ke pelanggan
  if (draft?.problem)
    return (
      <section className="ipos-card ipos-card-body flex flex-col gap-3">
        <p className="ipos-danger-text" role="alert">
          Belum bisa dicetak. {draft.problem}
        </p>
        {back}
      </section>
    );
  const company = await readCompany(prisma);
  const dp = await salesDepositOf(prisma, d.id);
  const deposit = dp.paid.sub(dp.returned);
  const mark = d.status === "VOID" ? "DIBATALKAN" : d.status === "DRAFT" && !offer ? "DRAF, BELUM BERLAKU" : null;
  const c = d.customer;
  return (
    <div className="report">
      <style>{reportCss}</style>
      <div className="no-print mb-4 flex flex-wrap items-center gap-3">
        <PrintButton />
        <Link href={`/penjualan/pesanan/${d.id}/cetak${offer ? "" : "?jenis=penawaran"}`} replace className="ipos-btn">
          {offer ? "Ganti ke pesanan" : "Ganti ke penawaran harga"}
        </Link>
        {back}
      </div>
      <header className="report-head">
        <div className="text-lg font-bold">{company.name || "(Nama perusahaan belum diisi)"}</div>
        <div className="text-sm">{[company.address, company.phone].filter(Boolean).join(" · ")}</div>
        <h2 className="mt-3 text-xl font-bold">
          {offer ? "Penawaran Harga" : "Pesanan Penjualan"}
          {mark && ` (${mark})`}
        </h2>
        <div className="text-sm">
          Nomor: {d.number} · Tanggal: {tanggal(d.date, branch.timezone)} · Cabang: {branch.name}
        </div>
        <div className="mt-2 text-sm">
          Kepada: <b>{c?.name ?? "-"}</b>
          {[c?.address, c?.city, c?.phone]
            .filter(Boolean)
            .map((t) => `, ${t}`)
            .join("")}
        </div>
        {d.sales.length > 0 && (
          <div className="text-sm">Sales: {d.sales.map((s) => s.salesperson.name).join(", ")}</div>
        )}
      </header>
      <table className="report-table" aria-label="Barang">
        <thead>
          <tr>
            <th style={{ width: 36 }}>No</th>
            <th>Item</th>
            <th className="num">Jumlah</th>
            <th>Satuan</th>
            <th className="num">Harga (Rp)</th>
            <th>Diskon (%)</th>
            <th className="num">Jumlah Rp</th>
          </tr>
        </thead>
        <tbody>
          {d.lines.map((l, i) => {
            const x = draft?.lines[i] ?? l;
            return (
              <tr key={l.id}>
                <td>{i + 1}</td>
                <td>
                  {l.item.name} ({l.item.code})
                </td>
                <td className="num">{Number(l.qty).toLocaleString("id-ID", { maximumFractionDigits: 4 })}</td>
                <td>{l.itemUnit.unit.name}</td>
                <td className="num">{rp(x.price)}</td>
                <td>{x.discount ?? "-"}</td>
                <td className="num">{rp(x.total)}</td>
              </tr>
            );
          })}
        </tbody>
        <DocTotals doc={d} span={6} />
      </table>
      {!offer && deposit.gt(0) && (
        <p className="mt-2 text-sm">
          DP diterima: <b>Rp{rp(deposit)}</b> · Sisa yang harus dibayar: <b>Rp{rp(d.total.sub(deposit))}</b>
        </p>
      )}
      {d.note && <p className="mt-2 text-sm">Catatan: {d.note}</p>}
      <div className="ipos-sign text-sm">
        <div>
          Hormat kami,<span>{company.name || " "}</span>
        </div>
        <div>
          {offer ? "Menyetujui" : "Pemesan"},<span>{c?.name ?? " "}</span>
        </div>
      </div>
    </div>
  );
}

export default function Page(props: Props) {
  return (
    <AppShell active="/penjualan/pesanan">
      <Suspense fallback={<Skeleton />}>
        <Isi {...props} />
      </Suspense>
    </AppShell>
  );
}
