import Link from "next/link";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { inputClass } from "@/components/field";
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
  const info = pageInfo(total, page);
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
        <form className="flex max-w-xl gap-3" role="search">
          <input
            name="q"
            defaultValue={q}
            maxLength={100}
            autoFocus
            placeholder="Nomor nota atau nama pelanggan"
            aria-label="Cari nota"
            className={inputClass}
          />
          <button type="submit" className="ipos-btn">
            Cari
          </button>
        </form>
        <NoteTable rows={rows} timezone={branch.timezone} />
        <div className="flex items-center gap-3">
          <span>
            Halaman {info.current} dari {info.pages} ({total} nota)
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
