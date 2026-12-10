import Link from "next/link";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { DataTable } from "@/components/data-table";
import { can, requirePermission } from "@/lib/auth";
import { pageInfo, readParams } from "@/lib/paging";
import { prisma } from "@/lib/prisma";
import { isPromoActive, localParts, WEEKDAY_LABEL } from "@/lib/promo";
import { submit } from "./actions";

type Raw = string | string[] | undefined;
type SP = Promise<{ q?: Raw; page?: Raw; saved?: Raw }>;

const fmtDate = (d: Date) => d.toISOString().slice(0, 10).split("-").reverse().join("/");

async function Isi({ searchParams }: { searchParams: SP }) {
  const { user, branch } = await requirePermission("promo.view");
  const perms = user.role.permissions;
  const canUpdate = can(perms, "promo.update");
  const canDelete = can(perms, "promo.delete");

  const sp = await searchParams;
  const { q, page } = readParams(sp);
  const where = q ? { name: { contains: q, mode: "insensitive" as const } } : {};
  const total = await prisma.promo.count({ where });
  const info = pageInfo(total, page);
  const rows = await prisma.promo.findMany({
    where,
    include: { _count: { select: { items: true } } },
    orderBy: [{ endDate: "desc" }, { id: "desc" }],
    skip: info.skip,
    take: info.take,
  });
  const now = localParts(new Date(), branch.timezone);

  return (
    <div className="flex flex-col gap-4">
      {sp.saved === "1" && <p role="status" className="ipos-success">Promo tersimpan.</p>}
      <DataTable
        basePath="/promo"
        q={q}
        total={total}
        current={info.current}
        pages={info.pages}
        rows={rows}
        columns={[
          { header: "Nama", cell: (r) => r.name },
          { header: "Periode", cell: (r) => `${fmtDate(r.startDate)} - ${fmtDate(r.endDate)}` },
          { header: "Jam", cell: (r) => (r.startTime && r.endTime ? `${r.startTime} - ${r.endTime}` : "Sepanjang hari") },
          { header: "Hari", cell: (r) => (r.weekdays.length ? r.weekdays.map((w) => WEEKDAY_LABEL[w]).join(", ") : "Setiap hari") },
          { header: "Prioritas", cell: (r) => r.priority },
          { header: "Item", cell: (r) => r._count.items },
          {
            header: "Status",
            cell: (r) => (!r.active ? "Nonaktif" : isPromoActive(r, now) ? "Sedang berlaku" : "Belum/tidak sedang berlaku"),
          },
          {
            header: "Aksi",
            cell: (r) => (
              <div className="flex flex-wrap items-center gap-3">
                <Link href={`/promo/${r.id}/item`} className="underline">Item</Link>
                {canUpdate && <Link href={`/promo/${r.id}/ubah`} className="underline">Ubah</Link>}
                {canUpdate && (
                  <ActionForm action={submit} label={r.active ? "Nonaktifkan" : "Aktifkan"}>
                    <input type="hidden" name="intent" value="toggle" />
                    <input type="hidden" name="id" value={r.id} />
                  </ActionForm>
                )}
                {canDelete && (
                  <ActionForm action={submit} label="Hapus">
                    <input type="hidden" name="intent" value="delete" />
                    <input type="hidden" name="id" value={r.id} />
                  </ActionForm>
                )}
              </div>
            ),
          },
        ]}
      />
    </div>
  );
}

async function NewButton() {
  const { user } = await requirePermission("promo.view");
  if (!can(user.role.permissions, "promo.create")) return null;
  return <Link href="/promo/baru" className="ipos-btn ipos-btn-primary">Promo baru</Link>;
}

export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <AppShell
      active="/promo"
      title="Promo Berjadwal"
      description="Diskon periode untuk item: tanggal, jam, hari, dan prioritas."
      actions={<Suspense fallback={null}><NewButton /></Suspense>}
    >
      <Suspense fallback={<div className="ipos-card ipos-card-body">Memuat...</div>}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}