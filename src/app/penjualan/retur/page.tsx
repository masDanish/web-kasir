import { DetailLink, EmptyRow, SearchForm } from "@/components/list-parts";
import { DocFilters } from "@/components/doc-filters";
import { docOrder, readDocList, type DocListSP } from "@/lib/core/doc-list";
import { Pager } from "@/components/pager";
import { rp, tanggal } from "@/lib/core/format";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { AddLink } from "@/components/page-intro";
import { Skeleton } from "@/components/skeleton";
import { StatusBadge } from "@/components/status-badge";
import { can, requirePermission } from "@/lib/core/auth";
import { pageInfo, readParams } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";

type SP = Promise<DocListSP>;

async function Isi({ searchParams }: { searchParams: SP }) {
  const { user, branch } = await requirePermission("returjual.view");
  const sp = await searchParams;
  const { q, page } = readParams(sp);
  const list = readDocList(sp, branch.timezone);
  const warehouses = await prisma.warehouse.findMany({
    where: { branchId: branch.id, isTransit: false },
    select: { id: true, name: true },
    orderBy: { id: "asc" },
  });
  const like = { contains: q, mode: "insensitive" as const };
  const where = {
    branchId: branch.id,
    type: "SALES_RETURN" as const,
    ...(list.since && { date: { gte: list.since } }),
    ...(list.warehouseId && { warehouseId: list.warehouseId }),
    ...(q ? { OR: [{ number: like }, { customer: { name: like } }, { source: { number: like } }] } : {}),
  };
  const total = await prisma.document.count({ where });
  const info = await pageInfo(total, page);
  const rows = await prisma.document.findMany({
    where,
    orderBy: docOrder(list.sort, "customer"),
    skip: info.skip,
    take: info.take,
    select: {
      id: true,
      number: true,
      date: true,
      total: true,
      status: true,
      note: true,
      user: { select: { username: true } },
      customer: { select: { name: true } },
      source: { select: { number: true } },
    },
  });
  const link = (p: number) =>
    `/penjualan/retur?${new URLSearchParams({ ...(q && { q }), ...list.params, page: String(p) })}`;
  return (
    <section className="ipos-card ipos-card-body flex flex-col gap-4">
      <div className="ipos-table-toolbar">
        <SearchForm
          q={q}
          placeholder="Nomor retur, faktur, nota, atau pelanggan"
          label="Cari retur"
          resetHref={q || list.active ? "/penjualan/retur" : undefined}
        >
          <DocFilters value={list} warehouses={warehouses} party="Pelanggan" />
        </SearchForm>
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
              <EmptyRow span={7} filtered={!!q || list.active}>
                {q || list.active ? "Tidak ada retur yang cocok." : "Belum ada retur penjualan."}
              </EmptyRow>
            ) : (
              rows.map((d) => (
                <tr key={d.id}>
                  <td>
                    {d.number}
                    <small className="ipos-muted block">oleh {d.user.username}</small>
                  </td>
                  <td>{tanggal(d.date, branch.timezone)}</td>
                  <td>
                    {d.customer?.name ?? "Umum"}
                    {d.note && <small className="ipos-muted block">{d.note}</small>}
                  </td>
                  <td>{d.source?.number ?? "Tanpa faktur"}</td>
                  <td className="num">{rp(d.total)}</td>
                  <td>
                    <StatusBadge active={d.status === "POSTED"} activeLabel="Terposting" inactiveLabel="Dibatalkan" />
                  </td>
                  <td>
                    <DetailLink href={`/penjualan/retur/${d.id}`} name={d.number} />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <Pager current={info.current} pages={info.pages} total={total} link={link} />
    </section>
  );
}

export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <AppShell
      active="/penjualan/retur"
      title="Retur Penjualan"
      description="Barang yang dikembalikan pelanggan, dari faktur, nota kasir, atau tanpa faktur."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
