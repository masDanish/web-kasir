import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { can, requirePermission } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { shiftSummary } from "@/lib/shift";
import { DrawerTable, rp, selisihText, ShiftTable, waktu } from "../summary";

type Params = Promise<{ id: string }>;

async function Isi({ params }: { params: Params }) {
  const { user, branch } = await requirePermission("kasir.view");
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) notFound();
  const seeAll = can(user.role.permissions, "kasir.delete");
  const shift = await prisma.cashierShift.findFirst({
    where: { id, branchId: branch.id, ...(seeAll ? {} : { userId: user.id }) },
    include: { user: { select: { username: true } }, entries: { orderBy: { id: "desc" } } },
  });
  if (!shift) notFound();
  const s = await shiftSummary(prisma, shift.id);

  return (
    <div className="flex flex-col gap-5">
      <Link href="/kasir/shift" className="ipos-back-link"><ArrowLeft size={15} /> Kembali ke shift</Link>
      <section className="ipos-card">
        <div className="ipos-card-title">Shift {shift.user.username}</div>
        <div className="ipos-card-body flex flex-col gap-4">
          <p>Buka: <b>{waktu(shift.openedAt, branch.timezone)}</b> · Tutup: <b>{shift.closedAt ? waktu(shift.closedAt, branch.timezone) : "masih terbuka"}</b></p>
          <ShiftTable s={s} />
          {shift.closingCash && shift.expectedCash && (
            <p>Uang fisik: <b>{rp(shift.closingCash)}</b> · Selisih: <b>{selisihText(shift.closingCash.sub(shift.expectedCash))}</b></p>
          )}
          {shift.closingNote && <p>Catatan: {shift.closingNote}</p>}
        </div>
      </section>
      <section className="ipos-card">
        <div className="ipos-card-title">Kas masuk dan keluar laci</div>
        <div className="ipos-card-body"><DrawerTable rows={shift.entries} timezone={branch.timezone} /></div>
      </section>
    </div>
  );
}

export default function Page({ params }: { params: Params }) {
  return (
    <AppShell active="/kasir/shift" title="Rincian Shift">
      <Suspense fallback={<Skeleton />}><Isi params={params} /></Suspense>
    </AppShell>
  );
}
