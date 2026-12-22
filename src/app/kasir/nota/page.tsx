import { SearchForm } from "@/components/list-parts";
import { DocFilters } from "@/components/doc-filters";
import { docOrder, readDocList, type DocListSP } from "@/lib/core/doc-list";
import { Pager } from "@/components/pager";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { can, requirePermission } from "@/lib/core/auth";
import { first, pageInfo, readParams } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";
import { noteInclude, NoteTable } from "./note-table";

type SP = Promise<DocListSP & { pending?: string | string[] }>;

async function Isi({ searchParams }: { searchParams: SP }) {
  const { user, branch } = await requirePermission("kasir.view");
  const seeAll = can(user.role.permissions, "kasir.delete"); // supervisor melihat nota semua kasir cabang ini
  const sp = await searchParams;
  const { q, page } = readParams(sp);
  const list = readDocList({ ...sp, gudang: undefined }, branch.timezone);
  // "Hanya Tampil Pending" di Daftar Kasir iPOS: transaksi yang ditahan dan belum menjadi nota
  const pending = first(sp.pending) === "1";
  const where = {
    branchId: branch.id,
    type: "POS_SALE" as const,
    status: pending ? ("DRAFT" as const) : { not: "DRAFT" as const },
    ...(list.since && { date: { gte: list.since } }),
    ...(seeAll ? {} : { userId: user.id }),
    ...(q
      ? {
          OR: [
            { number: { contains: q, mode: "insensitive" as const } },
            { customer: { name: { contains: q, mode: "insensitive" as const } } },
          ],
        }
      : {}),
  };
  const total = await prisma.document.count({ where });
  const info = await pageInfo(total, page);
  const rows = await prisma.document.findMany({
    where,
    include: noteInclude,
    orderBy: docOrder(list.sort, "customer"),
    skip: info.skip,
    take: info.take,
  });
  const link = (p: number) =>
    `/kasir/nota?${new URLSearchParams({ ...(q && { q }), ...list.params, ...(pending && { pending: "1" }), page: String(p) })}`;
  return (
    <section className="ipos-card">
      <div className="ipos-card-title">{seeAll ? "Nota cabang ini" : "Nota saya"}</div>
      <div className="ipos-card-body flex flex-col gap-3">
        <SearchForm
          q={q}
          placeholder="Nomor nota atau nama pelanggan"
          label="Cari nota"
          resetHref={q || list.active || pending ? "/kasir/nota" : undefined}
          autoFocus
        >
          <DocFilters value={list} party="Pelanggan" />
          <label className="flex items-center gap-2">
            <input type="checkbox" name="pending" value="1" defaultChecked={pending} />
            <span>Hanya tampil pending</span>
          </label>
        </SearchForm>
        <NoteTable rows={rows} timezone={branch.timezone} />
        <Pager current={info.current} pages={info.pages} total={total} link={link} />
      </div>
    </section>
  );
}

export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <AppShell
      active="/kasir/nota"
      title="Nota Kasir"
      description="Cari nota untuk melihat rinciannya, mencetak ulang, atau membatalkan."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
