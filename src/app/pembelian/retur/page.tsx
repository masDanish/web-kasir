import { DetailLink, EmptyRow, SearchForm } from "@/components/list-parts";
import { Pager } from "@/components/pager";
import { rp, tanggal } from "@/lib/core/format";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { AddLink } from "@/components/page-intro";
import { Skeleton } from "@/components/skeleton";
import { StatusBadge } from "@/components/status-badge";
import { can, requirePermission } from "@/lib/core/auth";
import { pageInfo, readParams, type SP } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";

async function Isi({ searchParams }: { searchParams: SP }) {
  const { user, branch } = await requirePermission("returbeli.view");
  const { q, page } = readParams(await searchParams);
  const like = { contains: q, mode: "insensitive" as const };
  const where = {
    branchId: branch.id,
    type: "PURCHASE_RETURN" as const,
    ...(q ? { OR: [{ number: like }, { supplier: { name: like } }, { source: { number: like } }] } : {}),
  };
  const total = await prisma.document.count({ where });
  const info = await pageInfo(total, page);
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
      supplier: { select: { name: true } },
      source: { select: { number: true } },
    },
  });
  const link = (p: number) => `/pembelian/retur?${new URLSearchParams({ ...(q && { q }), page: String(p) })}`;
  return (
    <section className="ipos-card ipos-card-body flex flex-col gap-4">
      <div className="ipos-table-toolbar">
        <SearchForm
          q={q}
          placeholder="Nomor retur, faktur, atau supplier"
          label="Cari retur"
          resetHref={q ? "/pembelian/retur" : undefined}
        />
        <div className="ipos-table-toolbar-end">
          <span className="ipos-table-count">{total.toLocaleString("id-ID")} retur</span>
          {can(user.role.permissions, "returbeli.create") && (
            <AddLink href="/pembelian/retur/baru" label="Buat retur" />
          )}
        </div>
      </div>
      <div className="ipos-table-wrap ipos-table-scroll">
        <table className="ipos-table" aria-label="Retur pembelian">
          <thead>
            <tr>
              <th>Nomor</th>
              <th>Tanggal</th>
              <th>Supplier</th>
              <th>Faktur</th>
              <th className="text-right">Total (Rp)</th>
              <th>Status</th>
              <th>Aksi</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <EmptyRow span={7} filtered={!!q}>
                {q ? "Tidak ada retur yang cocok." : "Belum ada retur pembelian."}
              </EmptyRow>
            ) : (
              rows.map((d) => (
                <tr key={d.id}>
                  <td>{d.number}</td>
                  <td>{tanggal(d.date, branch.timezone)}</td>
                  <td>{d.supplier?.name ?? "-"}</td>
                  <td>{d.source?.number ?? "-"}</td>
                  <td className="num">{rp(d.total)}</td>
                  <td>
                    <StatusBadge active={d.status === "POSTED"} activeLabel="Terposting" inactiveLabel="Dibatalkan" />
                  </td>
                  <td>
                    <DetailLink href={`/pembelian/retur/${d.id}`} name={d.number} />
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
      active="/pembelian/retur"
      title="Retur Pembelian"
      description="Barang yang dikirim balik ke supplier, selalu dari sebuah faktur."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
