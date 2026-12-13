import Link from "next/link";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { inputClass } from "@/components/field";
import { AddLink } from "@/components/page-intro";
import { Skeleton } from "@/components/skeleton";
import type { Prisma } from "@/generated/prisma/client";
import { can, requirePermission } from "@/lib/core/auth";
import { STATUS_LABEL } from "@/lib/core/dates";
import { first, pageInfo, readParams } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";
import { receivableFrom, receivableSelect } from "@/lib/sales/receivable";
import { rp } from "../../kasir/shift/summary";
import { tanggal } from "../../pembelian/pesanan/parts";
import { InvoiceBadge } from "../../pembelian/faktur/parts";

type Raw = string | string[] | undefined;
type SP = Promise<{ q?: Raw; page?: Raw; status?: Raw }>;
const STATUSES = ["DRAFT", "POSTED", "VOID"] as const;

async function Isi({ searchParams }: { searchParams: SP }) {
  const { user, branch } = await requirePermission("penjualan.view");
  const allow = (p: string) => can(user.role.permissions, p);
  const sp = await searchParams;
  const { q, page } = readParams(sp);
  const status = STATUSES.find((s) => s === first(sp.status));
  const like = { contains: q, mode: "insensitive" as const };
  const where: Prisma.DocumentWhereInput = {
    branchId: branch.id,
    type: "SALE",
    status,
    ...(q ? { OR: [{ number: like }, { customer: { name: like } }, { source: { number: like } }] } : {}),
  };
  const total = await prisma.document.count({ where });
  const info = pageInfo(total, page);
  const rows = await prisma.document.findMany({
    where,
    orderBy: { id: "desc" },
    skip: info.skip,
    take: info.take,
    select: {
      ...receivableSelect,
      id: true,
      number: true,
      date: true,
      dueDate: true,
      customer: { select: { name: true } },
    },
  });
  const link = (p: number) =>
    `/penjualan/faktur?${new URLSearchParams({ ...(q && { q }), ...(status && { status }), page: String(p) })}`;
  return (
    <section className="ipos-card ipos-card-body flex flex-col gap-4">
      <div className="ipos-table-toolbar">
        <form className="ipos-table-search flex-wrap" role="search">
          <input
            name="q"
            defaultValue={q}
            maxLength={100}
            placeholder="Nomor faktur, pesanan, atau pelanggan"
            aria-label="Cari faktur"
          />
          <select
            name="status"
            defaultValue={status ?? ""}
            aria-label="Status"
            className={inputClass}
            style={{ width: "auto" }}
          >
            <option value="">Semua status</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
          <button type="submit" className="ipos-btn">
            Cari
          </button>
        </form>
        <div className="ipos-table-toolbar-end">
          <span className="ipos-table-count">{total.toLocaleString("id-ID")} faktur</span>
          {allow("penjualan.create") && allow("pesananjual.view") && (
            <Link href="/penjualan/pesanan?status=menunggu" className="ipos-btn">
              Kirim dari pesanan
            </Link>
          )}
          {allow("penjualan.create") && <AddLink href="/penjualan/faktur/baru" label="Jual langsung" />}
        </div>
      </div>
      <div className="ipos-table-wrap ipos-table-scroll">
        <table className="ipos-table" aria-label="Faktur penjualan">
          <thead>
            <tr>
              <th>Nomor</th>
              <th>Tanggal</th>
              <th>Pelanggan</th>
              <th className="text-right">Total (Rp)</th>
              <th className="text-right">Sisa piutang (Rp)</th>
              <th>Jatuh tempo</th>
              <th>Status</th>
              <th>Aksi</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={8}>{q || status ? "Tidak ada faktur yang cocok." : "Belum ada faktur penjualan."}</td>
              </tr>
            ) : (
              rows.map((d) => {
                const { balance } = receivableFrom(d);
                return (
                  <tr key={d.id}>
                    <td>{d.number}</td>
                    <td>{tanggal(d.date, branch.timezone)}</td>
                    <td>{d.customer?.name ?? "Umum"}</td>
                    <td className="num">{rp(d.total)}</td>
                    <td className="num">{d.status === "POSTED" ? rp(balance) : "-"}</td>
                    <td>{balance.gt(0) && d.dueDate ? tanggal(d.dueDate, branch.timezone) : "-"}</td>
                    <td>
                      <InvoiceBadge status={d.status} balance={balance} />
                    </td>
                    <td>
                      <Link href={`/penjualan/faktur/${d.id}`} className="ipos-link" aria-label={`Rincian ${d.number}`}>
                        Rincian
                      </Link>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      {info.pages > 1 && (
        <div className="flex items-center gap-3">
          <span>
            Halaman {info.current} dari {info.pages}
          </span>
          {info.current > 1 && (
            <Link className="ipos-link" href={link(info.current - 1)}>
              Sebelumnya
            </Link>
          )}
          {info.current < info.pages && (
            <Link className="ipos-link" href={link(info.current + 1)}>
              Berikutnya
            </Link>
          )}
        </div>
      )}
    </section>
  );
}

export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <AppShell
      active="/penjualan/faktur"
      title="Faktur Penjualan"
      description="Penjualan di luar kasir. Saat diposting, stok berkurang dan sisa tagihan menjadi piutang."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
