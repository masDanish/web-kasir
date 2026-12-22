import Link from "next/link";
import { DetailLink, EmptyRow, SearchForm } from "@/components/list-parts";
import { DocFilters } from "@/components/doc-filters";
import { docOrder, readDocList, type DocListSP } from "@/lib/core/doc-list";
import { Pager } from "@/components/pager";
import { rp, tanggal } from "@/lib/core/format";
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
import { InvoiceBadge } from "../../pembelian/faktur/parts";

type Raw = string | string[] | undefined;
type SP = Promise<DocListSP & { status?: Raw }>;
const STATUSES = ["DRAFT", "POSTED", "VOID"] as const;

async function Isi({ searchParams }: { searchParams: SP }) {
  const { user, branch } = await requirePermission("penjualan.view");
  const allow = (p: string) => can(user.role.permissions, p);
  const sp = await searchParams;
  const { q, page } = readParams(sp);
  const status = STATUSES.find((s) => s === first(sp.status));
  const list = readDocList(sp, branch.timezone);
  const warehouses = await prisma.warehouse.findMany({
    where: { branchId: branch.id, isTransit: false },
    select: { id: true, name: true },
    orderBy: { id: "asc" },
  });
  const like = { contains: q, mode: "insensitive" as const };
  const where: Prisma.DocumentWhereInput = {
    branchId: branch.id,
    type: "SALE",
    status,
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
      ...receivableSelect,
      id: true,
      number: true,
      date: true,
      dueDate: true,
      note: true,
      user: { select: { username: true } },
      updatedBy: { select: { username: true } },
      customer: { select: { name: true } },
    },
  });
  const link = (p: number) =>
    `/penjualan/faktur?${new URLSearchParams({ ...(q && { q }), ...(status && { status }), ...list.params, page: String(p) })}`;
  return (
    <section className="ipos-card ipos-card-body flex flex-col gap-4">
      <div className="ipos-table-toolbar">
        <SearchForm
          q={q}
          placeholder="Nomor faktur, pesanan, atau pelanggan"
          label="Cari faktur"
          resetHref={q || status || list.active ? "/penjualan/faktur" : undefined}
        >
          <select
            key={status}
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
          <DocFilters value={list} warehouses={warehouses} party="Pelanggan" />
        </SearchForm>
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
              <EmptyRow span={8} filtered={!!(q || status || list.active)}>
                {q || status || list.active ? "Tidak ada faktur yang cocok." : "Belum ada faktur penjualan."}
              </EmptyRow>
            ) : (
              rows.map((d) => {
                const { balance } = receivableFrom(d);
                return (
                  <tr key={d.id}>
                    <td>
                      {d.number}
                      <small className="ipos-muted block">
                        oleh {d.user.username}
                        {d.updatedBy && `, diubah ${d.updatedBy.username}`}
                      </small>
                    </td>
                    <td>{tanggal(d.date, branch.timezone)}</td>
                    <td>
                      {d.customer?.name ?? "Umum"}
                      {d.note && <small className="ipos-muted block">{d.note}</small>}
                    </td>
                    <td className="num">{rp(d.total)}</td>
                    <td className="num">{d.status === "POSTED" ? rp(balance) : "-"}</td>
                    <td>{balance.gt(0) && d.dueDate ? tanggal(d.dueDate, branch.timezone) : "-"}</td>
                    <td>
                      <InvoiceBadge status={d.status} balance={balance} />
                    </td>
                    <td>
                      <DetailLink href={`/penjualan/faktur/${d.id}`} name={d.number} />
                    </td>
                  </tr>
                );
              })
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
