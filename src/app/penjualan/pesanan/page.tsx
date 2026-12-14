import { DetailLink, EmptyRow, SearchForm } from "@/components/list-parts";
import { Pager } from "@/components/pager";
import { rp, tanggal } from "@/lib/core/format";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { inputClass } from "@/components/field";
import { AddLink } from "@/components/page-intro";
import { Skeleton } from "@/components/skeleton";
import type { Prisma } from "@/generated/prisma/client";
import { can, requirePermission } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";
import { SALES_ORDER_STATE_LABEL } from "@/lib/sales/sales-order";
import { first, pageInfo, readParams } from "@/lib/core/paging";
import { orderState } from "@/lib/purchase/orders";
import { OrderBadge } from "../../pembelian/pesanan/parts";

type Raw = string | string[] | undefined;
type SP = Promise<{ q?: Raw; page?: Raw; status?: Raw }>;

const open: Prisma.DocumentWhereInput = { lines: { some: { fulfilledQty: { lt: prisma.documentLine.fields.qty } } } };
const FILTERS: Record<string, { label: string; where: Prisma.DocumentWhereInput }> = {
  draf: { label: "Draf", where: { status: "DRAFT" } },
  menunggu: { label: "Menunggu pengiriman", where: { status: "POSTED", closedAt: null, ...open } },
  selesai: {
    label: "Selesai atau ditutup",
    where: { status: "POSTED", OR: [{ closedAt: { not: null } }, { NOT: open }] },
  },
  batal: { label: "Dibatalkan", where: { status: "VOID" } },
};

async function Isi({ searchParams }: { searchParams: SP }) {
  const { user, branch } = await requirePermission("pesananjual.view");
  const sp = await searchParams;
  const { q, page } = readParams(sp);
  const status = Object.hasOwn(FILTERS, first(sp.status)) ? first(sp.status) : "";
  const like = { contains: q, mode: "insensitive" as const };
  const where: Prisma.DocumentWhereInput = {
    branchId: branch.id,
    type: "SALES_ORDER",
    AND: [status ? FILTERS[status].where : {}, q ? { OR: [{ number: like }, { customer: { name: like } }] } : {}],
  };
  const total = await prisma.document.count({ where });
  const info = await pageInfo(total, page);
  const rows = await prisma.document.findMany({
    where,
    orderBy: { id: "desc" },
    skip: info.skip,
    take: info.take,
    include: { customer: { select: { name: true } }, lines: { select: { qty: true, fulfilledQty: true } } },
  });
  const link = (p: number) =>
    `/penjualan/pesanan?${new URLSearchParams({ ...(q && { q }), ...(status && { status }), page: String(p) })}`;
  return (
    <section className="ipos-card ipos-card-body flex flex-col gap-4">
      <div className="ipos-table-toolbar">
        <SearchForm
          q={q}
          placeholder="Nomor atau nama pelanggan"
          label="Cari pesanan"
          resetHref={q || status ? "/penjualan/pesanan" : undefined}
        >
          <select
            key={status}
            name="status"
            defaultValue={status}
            aria-label="Status"
            className={inputClass}
            style={{ width: "auto" }}
          >
            <option value="">Semua status</option>
            {Object.entries(FILTERS).map(([k, f]) => (
              <option key={k} value={k}>
                {f.label}
              </option>
            ))}
          </select>
        </SearchForm>
        <div className="ipos-table-toolbar-end">
          <span className="ipos-table-count">{total.toLocaleString("id-ID")} pesanan</span>
          {can(user.role.permissions, "pesananjual.create") && (
            <AddLink href="/penjualan/pesanan/baru" label="Buat pesanan" />
          )}
        </div>
      </div>
      <div className="ipos-table-wrap ipos-table-scroll">
        <table className="ipos-table" aria-label="Pesanan penjualan">
          <thead>
            <tr>
              <th>Nomor</th>
              <th>Tanggal</th>
              <th>Pelanggan</th>
              <th className="text-right">Total (Rp)</th>
              <th>Status</th>
              <th>Aksi</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <EmptyRow span={6} filtered={!!(q || status)}>
                {q || status ? "Tidak ada pesanan yang cocok." : "Belum ada pesanan penjualan."}
              </EmptyRow>
            ) : (
              rows.map((d) => (
                <tr key={d.id}>
                  <td>{d.number}</td>
                  <td>{tanggal(d.date, branch.timezone)}</td>
                  <td>{d.customer?.name ?? "-"}</td>
                  <td className="num">{rp(d.total)}</td>
                  <td>
                    <OrderBadge state={orderState(d)} labels={SALES_ORDER_STATE_LABEL} />
                  </td>
                  <td>
                    <DetailLink href={`/penjualan/pesanan/${d.id}`} name={d.number} />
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
      active="/penjualan/pesanan"
      title="Pesanan Penjualan"
      description="Pesanan pelanggan, uang mukanya, dan penawaran harga. Stok dan piutang baru berubah saat fakturnya diposting."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
