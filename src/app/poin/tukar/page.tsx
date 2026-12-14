import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { DetailLink, EmptyRow, SearchForm } from "@/components/list-parts";
import { Pager } from "@/components/pager";
import { AddLink } from "@/components/page-intro";
import { Skeleton } from "@/components/skeleton";
import type { Prisma } from "@/generated/prisma/client";
import { can, requirePermission } from "@/lib/core/auth";
import { waktu } from "@/lib/core/format";
import { pageInfo, readParams, type SP } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";
import { StockBadge } from "../../persediaan/pages";
import { poin } from "../text";

async function Isi({ searchParams }: { searchParams: SP }) {
  const { user, branch } = await requirePermission("poin.view");
  const { q, page } = readParams(await searchParams);
  const like = { contains: q, mode: "insensitive" as const };
  const where: Prisma.StockDocumentWhereInput = {
    type: "POINT_REDEEM",
    branchId: branch.id,
    ...(q && {
      OR: [
        { number: like },
        { customer: { OR: [{ name: like }, { code: like }] } },
        { lines: { some: { item: { OR: [{ code: like }, { name: like }] } } } },
      ],
    }),
  };
  const total = await prisma.stockDocument.count({ where });
  const info = await pageInfo(total, page);
  const rows = await prisma.stockDocument.findMany({
    where,
    orderBy: { id: "desc" },
    skip: info.skip,
    take: info.take,
    include: {
      customer: { select: { name: true } },
      user: { select: { username: true } },
      points: { where: { reversesId: null } },
      lines: { include: { item: { select: { name: true } } }, orderBy: { id: "asc" } },
    },
  });
  const link = (p: number) => `/poin/tukar?${new URLSearchParams({ ...(q && { q }), page: String(p) })}`;
  return (
    <section className="ipos-card ipos-card-body flex flex-col gap-4">
      <div className="ipos-table-toolbar">
        <SearchForm q={q} placeholder="Nomor, pelanggan, atau barang" resetHref={q ? "/poin/tukar" : undefined} />
        {can(user.role.permissions, "tukarpoin.create") && (
          <div className="ipos-table-toolbar-end">
            <AddLink href="/poin/tukar/baru" label="Tukar Poin Baru" />
          </div>
        )}
      </div>
      <div className="ipos-table-wrap ipos-table-scroll">
        <table className="ipos-table" aria-label="Penukaran poin">
          <thead>
            <tr>
              <th>Nomor</th>
              <th>Waktu</th>
              <th>Pelanggan</th>
              <th>Barang</th>
              <th className="text-right">Poin</th>
              <th>Oleh</th>
              <th>Status</th>
              <th>Aksi</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <EmptyRow span={8} filtered={Boolean(q)}>
                {q ? "Tidak ada penukaran yang cocok." : "Belum ada penukaran poin."}
              </EmptyRow>
            )}
            {rows.map((d) => (
              <tr key={d.id}>
                <td>{d.number}</td>
                <td>{waktu(d.date, branch.timezone)}</td>
                <td>{d.customer?.name ?? "-"}</td>
                <td>{d.lines.map((l) => l.item.name).join(", ")}</td>
                <td className="num">{poin(-d.points.reduce((s, p) => s + p.points, 0))}</td>
                <td>{d.user?.username ?? "-"}</td>
                <td>
                  <StockBadge doc={d} />
                </td>
                <td>
                  <DetailLink href={`/poin/tukar/${d.id}`} name={d.number} />
                </td>
              </tr>
            ))}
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
      active="/poin/tukar"
      title="Tukar Poin"
      description="Penukaran poin pelanggan dengan barang di cabang ini."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
