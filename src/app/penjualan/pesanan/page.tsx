import { DetailLink, EmptyRow, SearchForm } from "@/components/list-parts";
import { DocFilters } from "@/components/doc-filters";
import { docOrder, readDocList, type DocListSP } from "@/lib/core/doc-list";
import { Pager } from "@/components/pager";
import { jumlah, rp, tanggal } from "@/lib/core/format";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { inputClass } from "@/components/field";
import { AddLink } from "@/components/page-intro";
import { Skeleton } from "@/components/skeleton";
import { Prisma } from "@/generated/prisma/client";
import { can, requirePermission } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";
import { SALES_ORDER_STATE_LABEL } from "@/lib/sales/sales-order";
import { first, pageInfo, readParams } from "@/lib/core/paging";
import { orderState } from "@/lib/purchase/orders";
import { OrderBadge } from "../../pembelian/pesanan/parts";

type Raw = string | string[] | undefined;
type SP = Promise<DocListSP & { status?: Raw }>;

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

const sumOf = (list: Prisma.Decimal[]) => list.reduce((s, x) => s.add(x), new Prisma.Decimal(0));

async function Isi({ searchParams }: { searchParams: SP }) {
  const { user, branch } = await requirePermission("pesananjual.view");
  const sp = await searchParams;
  const { q, page } = readParams(sp);
  const status = Object.hasOwn(FILTERS, first(sp.status)) ? first(sp.status) : "";
  const list = readDocList(sp, branch.timezone);
  const warehouses = await prisma.warehouse.findMany({
    where: { branchId: branch.id, isTransit: false },
    select: { id: true, name: true },
    orderBy: { id: "asc" },
  });
  const like = { contains: q, mode: "insensitive" as const };
  const where: Prisma.DocumentWhereInput = {
    branchId: branch.id,
    type: "SALES_ORDER",
    ...(list.since && { date: { gte: list.since } }),
    ...(list.warehouseId && { warehouseId: list.warehouseId }),
    AND: [status ? FILTERS[status].where : {}, q ? { OR: [{ number: like }, { customer: { name: like } }] } : {}],
  };
  const total = await prisma.document.count({ where });
  const info = await pageInfo(total, page);
  const rows = await prisma.document.findMany({
    where,
    orderBy: docOrder(list.sort, "customer"),
    skip: info.skip,
    take: info.take,
    include: {
      customer: { select: { name: true } },
      user: { select: { username: true } },
      updatedBy: { select: { username: true } },
      lines: { select: { qty: true, fulfilledQty: true } },
    },
  });
  const link = (p: number) =>
    `/penjualan/pesanan?${new URLSearchParams({ ...(q && { q }), ...(status && { status }), ...list.params, page: String(p) })}`;
  return (
    <section className="ipos-card ipos-card-body flex flex-col gap-4">
      <div className="ipos-table-toolbar">
        <SearchForm
          q={q}
          placeholder="Nomor atau nama pelanggan"
          label="Cari pesanan"
          resetHref={q || status || list.active ? "/penjualan/pesanan" : undefined}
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
          <DocFilters value={list} warehouses={warehouses} party="Pelanggan" />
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
              <th>Tanggal kirim</th>
              <th>Pelanggan</th>
              <th className="text-right">Dipesan</th>
              <th className="text-right">Dikirim</th>
              <th className="text-right">Total (Rp)</th>
              <th>Status</th>
              <th>Aksi</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <EmptyRow span={9} filtered={!!(q || status || list.active)}>
                {q || status || list.active ? "Tidak ada pesanan yang cocok." : "Belum ada pesanan penjualan."}
              </EmptyRow>
            ) : (
              rows.map((d) => (
                <tr key={d.id}>
                  <td>
                    {d.number}
                    <small className="ipos-muted block">
                      oleh {d.user.username}
                      {d.updatedBy && `, diubah ${d.updatedBy.username}`}
                    </small>
                  </td>
                  <td>{tanggal(d.date, branch.timezone)}</td>
                  <td>{d.deliveryDate ? tanggal(d.deliveryDate, branch.timezone) : "-"}</td>
                  <td>
                    {d.customer?.name ?? "-"}
                    {d.note && <small className="ipos-muted block">{d.note}</small>}
                  </td>
                  <td className="num">{jumlah(sumOf(d.lines.map((l) => l.qty)))}</td>
                  <td className="num">{jumlah(sumOf(d.lines.map((l) => l.fulfilledQty)))}</td>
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
