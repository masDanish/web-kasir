import Link from "next/link";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { AddLink } from "@/components/page-intro";
import { Skeleton } from "@/components/skeleton";
import { StatusBadge } from "@/components/status-badge";
import { can, requirePermission } from "@/lib/core/auth";
import { pageInfo, readParams, type SP } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";
import { rp } from "../../kasir/shift/summary";
import { tanggal } from "../../pembelian/pesanan/parts";

async function Isi({ searchParams }: { searchParams: SP }) {
  const { user, branch } = await requirePermission("returjual.view");
  const { q, page } = readParams(await searchParams);
  const like = { contains: q, mode: "insensitive" as const };
  const where = {
    branchId: branch.id,
    type: "SALES_RETURN" as const,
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
      id: true,
      number: true,
      date: true,
      total: true,
      status: true,
      customer: { select: { name: true } },
      source: { select: { number: true } },
    },
  });
  const link = (p: number) => `/penjualan/retur?${new URLSearchParams({ ...(q && { q }), page: String(p) })}`;
  return (
    <section className="ipos-card ipos-card-body flex flex-col gap-4">
      <div className="ipos-table-toolbar">
        <form className="ipos-table-search" role="search">
          <input
            name="q"
            defaultValue={q}
            maxLength={100}
            placeholder="Nomor retur, faktur, nota, atau pelanggan"
            aria-label="Cari retur"
          />
          <button type="submit" className="ipos-btn">
            Cari
          </button>
        </form>
        <div className="ipos-table-toolbar-end">
          <span className="ipos-table-count">{total.toLocaleString("id-ID")} retur</span>
          {can(user.role.permissions, "returjual.create") && (
            <AddLink href="/penjualan/retur/baru" label="Buat retur" />
          )}
        </div>
      </div>
      <div className="ipos-table-wrap ipos-table-scroll">
        <table className="ipos-table" aria-label="Retur penjualan">
          <thead>
            <tr>
              <th>Nomor</th>
              <th>Tanggal</th>
              <th>Pelanggan</th>
              <th>Dari penjualan</th>
              <th className="text-right">Total (Rp)</th>
              <th>Status</th>
              <th>Aksi</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={7}>{q ? "Tidak ada retur yang cocok." : "Belum ada retur penjualan."}</td>
              </tr>
            ) : (
              rows.map((d) => (
                <tr key={d.id}>
                  <td>{d.number}</td>
                  <td>{tanggal(d.date, branch.timezone)}</td>
                  <td>{d.customer?.name ?? "Umum"}</td>
                  <td>{d.source?.number ?? "-"}</td>
                  <td className="num">{rp(d.total)}</td>
                  <td>
                    <StatusBadge active={d.status === "POSTED"} activeLabel="Terposting" inactiveLabel="Dibatalkan" />
                  </td>
                  <td>
                    <Link href={`/penjualan/retur/${d.id}`} className="ipos-link" aria-label={`Rincian ${d.number}`}>
                      Rincian
                    </Link>
                  </td>
                </tr>
              ))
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
      active="/penjualan/retur"
      title="Retur Penjualan"
      description="Barang yang dikembalikan pelanggan, selalu dari sebuah faktur atau nota kasir."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
