import { DetailLink, EmptyRow, SearchForm } from "@/components/list-parts";
import { Pager } from "@/components/pager";
import { StatusBadge } from "@/components/status-badge";
import { AddLink } from "@/components/page-intro";
import { rp, tanggal } from "@/lib/core/format";
import { Skeleton } from "@/components/skeleton";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { can, requirePermission } from "@/lib/core/auth";
import { STATUS_LABEL } from "@/lib/core/dates";
import { pageInfo, readParams } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";

type Raw = string | string[] | undefined;
type SP = Promise<{ q?: Raw; page?: Raw }>;

async function Isi({ searchParams }: { searchParams: SP }) {
  const { branch } = await requirePermission("saldoawal.view");
  const { q, page } = readParams(await searchParams);
  const where = {
    type: "OPENING" as const,
    branchId: branch.id,
    ...(q ? { number: { contains: q, mode: "insensitive" as const } } : {}),
  };
  const total = await prisma.stockDocument.count({ where });
  const info = await pageInfo(total, page);
  const rows = await prisma.stockDocument.findMany({
    where,
    include: { toWarehouse: true, lines: { select: { qty: true, cost: true } } },
    orderBy: [{ date: "desc" }, { id: "desc" }],
    skip: info.skip,
    take: info.take,
  });

  return (
    <section className="ipos-card">
      <div className="ipos-card-body flex flex-col gap-4">
        <div className="ipos-table-toolbar">
          <SearchForm
            q={q}
            action="/saldo-awal"
            placeholder="Nomor dokumen"
            label="Cari nomor"
            resetHref={q ? "/saldo-awal" : undefined}
          />
          <div className="ipos-table-toolbar-end">
            <span className="ipos-table-count">{total.toLocaleString("id-ID")} dokumen</span>
          </div>
        </div>
        <div className="ipos-table-wrap ipos-table-scroll">
          <table className="ipos-table" aria-label="Saldo awal item">
            <thead>
              <tr>
                <th>Nomor</th>
                <th>Tanggal</th>
                <th>Gudang</th>
                <th className="text-right">Baris</th>
                <th className="text-right">Nilai (Rp)</th>
                <th>Status</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <EmptyRow span={7}>Belum ada dokumen saldo awal.</EmptyRow>
              ) : (
                rows.map((r) => {
                  const nilai = r.lines.reduce((s, l) => s + Number(l.qty) * Number(l.cost), 0);
                  return (
                    <tr key={r.id}>
                      <td>{r.number}</td>
                      <td>{tanggal(r.date, branch.timezone)}</td>
                      <td>{r.toWarehouse ? `${r.toWarehouse.code} - ${r.toWarehouse.name}` : "-"}</td>
                      <td className="num">{r.lines.length}</td>
                      <td className="num">{rp(nilai)}</td>
                      <td>
                        <StatusBadge
                          active
                          tone={r.status === "POSTED" ? "active" : r.status === "DRAFT" ? "pending" : "inactive"}
                          activeLabel={STATUS_LABEL[r.status] ?? r.status}
                        />
                      </td>
                      <td>
                        <DetailLink href={`/saldo-awal/${r.id}`} name={r.number} />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <Pager
          current={info.current}
          pages={info.pages}
          total={total}
          link={(p) => `/saldo-awal?${new URLSearchParams({ ...(q ? { q } : {}), page: String(p) })}`}
        />
      </div>
    </section>
  );
}

async function NewButton() {
  const { user } = await requirePermission("saldoawal.view");
  if (!can(user.role.permissions, "saldoawal.create")) return null;
  return <AddLink href="/saldo-awal/baru" label="Saldo awal baru" />;
}

export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <AppShell
      active="/saldo-awal"
      title="Saldo Awal Item"
      description="Stok awal per gudang. Setelah diposting menjadi lapisan pertama HPP FIFO dan dijurnal."
      actions={
        <Suspense fallback={null}>
          <NewButton />
        </Suspense>
      }
    >
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
