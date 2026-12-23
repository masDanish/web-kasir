import Link from "next/link";
import { Fact, Info } from "@/components/list-parts";
import { Pager } from "@/components/pager";
import { rp, selisihText, waktu } from "@/lib/core/format";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { can, requirePermission } from "@/lib/core/auth";
import { limitedBy } from "@/lib/core/limits";
import { pageInfo, readParams, type SP } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";
import { shiftSummary } from "@/lib/pos/shift";
import { noteInclude, NoteTable } from "../../nota/note-table";
import { DrawerTable, ShiftTable } from "../summary";

type Params = Promise<{ id: string }>;

async function Isi({ params, searchParams }: { params: Params; searchParams: SP }) {
  const { user, branch } = await requirePermission("kasir.view");
  if (limitedBy(user.role, "kasirlaporan")) redirect("/ditolak");
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) notFound();
  const seeAll = can(user.role.permissions, "kasir.delete");
  const shift = await prisma.cashierShift.findFirst({
    where: { id, branchId: branch.id, ...(seeAll ? {} : { userId: user.id }) },
    include: { user: { select: { username: true } }, entries: { orderBy: { id: "desc" } } },
  });
  if (!shift) notFound();
  const s = await shiftSummary(prisma, shift.id);
  const where = { shiftId: shift.id, type: "POS_SALE" as const, status: { not: "DRAFT" as const } };
  const count = await prisma.document.count({ where });
  const info = await pageInfo(count, readParams(await searchParams).page);
  const notes = await prisma.document.findMany({
    where,
    include: noteInclude,
    orderBy: { id: "desc" },
    skip: info.skip,
    take: info.take,
  });

  return (
    <div className="flex flex-col gap-5">
      <Link href="/kasir/shift" className="ipos-back-link">
        <ArrowLeft size={15} /> Kembali ke shift
      </Link>
      <section className="ipos-card">
        <div className="ipos-card-title">Shift {shift.user.username}</div>
        <div className="ipos-card-body flex flex-col gap-4">
          <Info>
            <Fact label="Buka">{waktu(shift.openedAt, branch.timezone)}</Fact>
            <Fact label="Tutup">{shift.closedAt ? waktu(shift.closedAt, branch.timezone) : "masih terbuka"}</Fact>
            {shift.closingNote && <Fact label="Catatan">{shift.closingNote}</Fact>}
          </Info>
          <ShiftTable s={s} />
          {shift.closingCash && shift.expectedCash && (
            <Info>
              <Fact label="Uang fisik">{rp(shift.closingCash)}</Fact>
              <Fact label="Selisih">{selisihText(shift.closingCash.sub(shift.expectedCash))}</Fact>
            </Info>
          )}
        </div>
      </section>
      <section className="ipos-card">
        <div className="ipos-card-title">Nota</div>
        <div className="ipos-card-body flex flex-col gap-3">
          <NoteTable rows={notes} timezone={branch.timezone} />
          <Pager current={info.current} pages={info.pages} total={count} link={(p) => `/kasir/shift/${id}?page=${p}`} />
        </div>
      </section>
      <section className="ipos-card">
        <div className="ipos-card-title">Kas masuk dan keluar laci</div>
        <div className="ipos-card-body">
          <DrawerTable rows={shift.entries} timezone={branch.timezone} />
        </div>
      </section>
    </div>
  );
}

export default function Page({ params, searchParams }: { params: Params; searchParams: SP }) {
  return (
    <AppShell active="/kasir/shift" title="Rincian Shift">
      <Suspense fallback={<Skeleton />}>
        <Isi params={params} searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
