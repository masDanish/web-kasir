import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { DataTable } from "@/components/data-table";
import { AddLink } from "@/components/page-intro";
import { ChipLink, EditLink, RowActions } from "@/components/row-actions";
import { Skeleton } from "@/components/skeleton";
import { StatusBadge } from "@/components/status-badge";
import { can, requirePermission } from "@/lib/core/auth";
import { pageInfo, readParams } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";
import { isPromoActive, localParts, WEEKDAY_LABEL } from "@/lib/catalog/promo";
import { submit } from "./actions";

type Raw = string | string[] | undefined;
type SP = Promise<{ q?: Raw; page?: Raw; saved?: Raw }>;

const fmtDate = (d: Date) => d.toISOString().slice(0, 10).split("-").reverse().join("/");

async function Isi({ searchParams }: { searchParams: SP }) {
  const { user, branch } = await requirePermission("promo.view");
  const perms = user.role.permissions;
  const canCreate = can(perms, "promo.create");
  const canUpdate = can(perms, "promo.update");
  const canDelete = can(perms, "promo.delete");

  const sp = await searchParams;
  const { q, page } = readParams(sp);
  const where = q ? { name: { contains: q, mode: "insensitive" as const } } : {};
  const total = await prisma.promo.count({ where });
  const info = await pageInfo(total, page);
  const rows = await prisma.promo.findMany({
    where,
    include: { _count: { select: { items: true } } },
    orderBy: [{ endDate: "desc" }, { id: "desc" }],
    skip: info.skip,
    take: info.take,
  });
  const now = localParts(new Date(), branch.timezone);

  return (
    <div className="flex flex-col gap-5">
      {sp.saved === "1" && (
        <p role="status" className="ipos-success">
          Promo tersimpan.
        </p>
      )}
      <DataTable
        basePath="/promo"
        q={q}
        total={total}
        current={info.current}
        pages={info.pages}
        rows={rows}
        action={canCreate ? <AddLink href="/promo/baru" label="Tambah Promo" /> : null}
        columns={[
          { header: "Nama", cell: (r) => r.name },
          { header: "Periode", cell: (r) => `${fmtDate(r.startDate)} - ${fmtDate(r.endDate)}` },
          {
            header: "Jam",
            cell: (r) => (r.startTime && r.endTime ? `${r.startTime} - ${r.endTime}` : "Sepanjang hari"),
          },
          {
            header: "Hari",
            cell: (r) => (r.weekdays.length ? r.weekdays.map((w) => WEEKDAY_LABEL[w]).join(", ") : "Setiap hari"),
          },
          { header: "Prioritas", className: "num", cell: (r) => r.priority },
          { header: "Item", cell: (r) => <ChipLink href={`/promo/${r.id}/item`}>{r._count.items} item</ChipLink> },
          {
            header: "Status",
            className: "ipos-status-column",
            cell: (r) => {
              const running = r.active && isPromoActive(r, now);
              return (
                <div className="ipos-status-cell">
                  <StatusBadge
                    active={r.active}
                    tone={!r.active ? "inactive" : running ? "active" : "pending"}
                    activeLabel={running ? "Berlaku" : "Terjadwal"}
                  />
                  {canUpdate && (
                    <ActionForm
                      action={submit}
                      label={r.active ? "Nonaktifkan" : "Aktifkan"}
                      switchToggle
                      active={r.active}
                    >
                      <input type="hidden" name="intent" value="toggle" />
                      <input type="hidden" name="id" value={r.id} />
                    </ActionForm>
                  )}
                </div>
              );
            },
          },
          {
            header: "Aksi",
            className: "text-right",
            cell: (r) => (
              <RowActions>
                {canUpdate && <EditLink href={`/promo/${r.id}/ubah`} label={`Ubah ${r.name}`} />}
                {canDelete && (
                  <ActionForm action={submit} label="Hapus" iconOnly itemKind="Promo" itemName={r.name}>
                    <input type="hidden" name="intent" value="delete" />
                    <input type="hidden" name="id" value={r.id} />
                  </ActionForm>
                )}
              </RowActions>
            ),
          },
        ]}
      />
    </div>
  );
}

export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <AppShell
      active="/promo"
      title="Promo Berjadwal"
      description="Diskon periode untuk item: tanggal, jam, hari, dan prioritas."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
