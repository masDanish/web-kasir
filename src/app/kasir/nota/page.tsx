import { SearchForm } from "@/components/list-parts";
import { Pager } from "@/components/pager";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { can, requirePermission } from "@/lib/core/auth";
import { pageInfo, readParams, type SP } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";
import { noteInclude, NoteTable } from "./note-table";

async function Isi({ searchParams }: { searchParams: SP }) {
  const { user, branch } = await requirePermission("kasir.view");
  const seeAll = can(user.role.permissions, "kasir.delete"); // supervisor melihat nota semua kasir cabang ini
  const { q, page } = readParams(await searchParams);
  const where = {
    branchId: branch.id,
    type: "POS_SALE" as const,
    status: { not: "DRAFT" as const },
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
    orderBy: { id: "desc" },
    skip: info.skip,
    take: info.take,
  });
  const link = (p: number) => `/kasir/nota?page=${p}${q ? `&q=${encodeURIComponent(q)}` : ""}`;
  return (
    <section className="ipos-card">
      <div className="ipos-card-title">{seeAll ? "Nota cabang ini" : "Nota saya"}</div>
      <div className="ipos-card-body flex flex-col gap-3">
        <SearchForm
          q={q}
          placeholder="Nomor nota atau nama pelanggan"
          label="Cari nota"
          resetHref={q ? "/kasir/nota" : undefined}
          autoFocus
        />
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
