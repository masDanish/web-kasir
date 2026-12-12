import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { can, requirePermission } from "@/lib/auth";
import { pageInfo, readParams, type SP } from "@/lib/paging";
import { prisma } from "@/lib/prisma";
import { shiftSummary } from "@/lib/shift";
import { DrawerTable, rp, selisihText, ShiftTable, waktu } from "../summary";

type Params = Promise<{ id: string }>;

async function Isi({ params, searchParams }: { params: Params; searchParams: SP }) {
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
  const where = { shiftId: shift.id, type: "POS_SALE" as const, status: { not: "DRAFT" as const } };
  const count = await prisma.document.count({ where });
  const info = pageInfo(count, readParams(await searchParams).page);
  const notes = await prisma.document.findMany({ where, include: { customer: { select: { name: true } } }, orderBy: { id: "desc" }, skip: info.skip, take: info.take });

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
        <div className="ipos-card-title">Nota</div>
        <div className="ipos-card-body flex flex-col gap-3">
          <div className="ipos-table-wrap ipos-table-scroll">
            <table className="ipos-table" aria-label="Nota pada shift ini">
              <thead><tr><th>Nomor</th><th>Waktu</th><th>Pelanggan</th><th className="text-right">Total (Rp)</th><th>Status</th><th>Aksi</th></tr></thead>
              <tbody>
                {notes.length === 0 ? <tr><td colSpan={6} className="p-4 text-center">Belum ada nota.</td></tr> : notes.map((n) => (
                  <tr key={n.id}>
                    <td>{n.number}</td>
                    <td>{waktu(n.date, branch.timezone)}</td>
                    <td>{n.customer?.name ?? "Umum"}</td>
                    <td className="text-right">{rp(n.total)}</td>
                    <td>{n.status === "VOID" ? "Dibatalkan" : "Selesai"}</td>
                    <td><a href={`/kasir/struk/${n.id}?ulang=1`} target="_blank" rel="noreferrer" className="ipos-link">Cetak ulang</a></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center gap-3">
            <span>Halaman {info.current} dari {info.pages} ({count} nota)</span>
            {info.current > 1 && <Link className="ipos-link" href={`/kasir/shift/${id}?page=${info.current - 1}`}>Sebelumnya</Link>}
            {info.current < info.pages && <Link className="ipos-link" href={`/kasir/shift/${id}?page=${info.current + 1}`}>Berikutnya</Link>}
          </div>
        </div>
      </section>
      <section className="ipos-card">
        <div className="ipos-card-title">Kas masuk dan keluar laci</div>
        <div className="ipos-card-body"><DrawerTable rows={shift.entries} timezone={branch.timezone} /></div>
      </section>
    </div>
  );
}

export default function Page({ params, searchParams }: { params: Params; searchParams: SP }) {
  return (
    <AppShell active="/kasir/shift" title="Rincian Shift">
      <Suspense fallback={<Skeleton />}><Isi params={params} searchParams={searchParams} /></Suspense>
    </AppShell>
  );
}
