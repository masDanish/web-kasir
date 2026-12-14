import { Skeleton } from "@/components/skeleton";
import Link from "next/link";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { DataTable } from "@/components/data-table";
import { AddLink } from "@/components/page-intro";
import { EditLink, RowActions } from "@/components/row-actions";
import { StatusBadge } from "@/components/status-badge";
import { Field, inputClass } from "@/components/field";
import { can, requirePermission } from "@/lib/core/auth";
import { pageInfo, readParams, type SP } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";
import { submit } from "./actions";

export async function Isi({ searchParams, formOnly = false }: { searchParams: SP; formOnly?: boolean }) {
  const { user } = await requirePermission("grup.view");
  const perms = user.role.permissions;
  const canCreate = can(perms, "grup.create");
  const canUpdate = can(perms, "grup.update");
  const canDelete = can(perms, "grup.delete");

  const { q, page, edit } = readParams(await searchParams);
  if (formOnly) await requirePermission(edit ? "grup.update" : "grup.create");
  const where = q ? { name: { contains: q, mode: "insensitive" as const } } : {};
  const total = await prisma.customerGroup.count({ where });
  const info = await pageInfo(total, page);
  const rows = await prisma.customerGroup.findMany({
    where,
    include: { _count: { select: { customers: true } } },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    skip: info.skip,
    take: info.take,
  });
  const editing = edit && canUpdate ? await prisma.customerGroup.findUnique({ where: { id: edit } }) : null;
  if (formOnly && edit && !editing)
    return (
      <div className="ipos-card ipos-card-body">
        Data tidak ditemukan atau tidak dapat diubah.{" "}
        <Link href="/grup" className="ipos-link">
          Kembali ke daftar
        </Link>
      </div>
    );

  return (
    <div className="flex flex-col gap-4">
      {formOnly && (canCreate || editing) && (
        <section className="ipos-card ipos-card-body">
          <h2 className="ipos-section-title">{editing ? "Ubah grup pelanggan" : "Tambah grup pelanggan"}</h2>
          <ActionForm action={submit} successHref="/grup" label={editing ? "Simpan perubahan" : "Tambah"}>
            <div key={`${editing?.id ?? "baru"}-${total}`} className="flex flex-wrap gap-3">
              <input type="hidden" name="intent" value="save" />
              <input type="hidden" name="id" value={editing?.id ?? ""} />
              <Field label="Nama *">
                <input name="name" defaultValue={editing?.name ?? ""} maxLength={60} className={inputClass} />
              </Field>
              <Field label="Level harga">
                <input
                  name="priceLevel"
                  type="number"
                  min={1}
                  max={10}
                  defaultValue={editing?.priceLevel ?? 1}
                  className={`${inputClass} w-28`}
                />
              </Field>
              <Field label="Diskon (contoh 10+5+2)">
                <input name="discount" defaultValue={editing?.discount ?? ""} maxLength={40} className={inputClass} />
              </Field>
            </div>
          </ActionForm>
        </section>
      )}

      {!formOnly && (
        <DataTable
          basePath="/grup"
          q={q}
          total={total}
          current={info.current}
          pages={info.pages}
          rows={rows}
          action={canCreate ? <AddLink href="/grup/tambah" label="Tambah Grup Pelanggan" /> : null}
          columns={[
            { header: "Nama", cell: (r) => r.name },
            { header: "Level harga", cell: (r) => r.priceLevel },
            { header: "Diskon", cell: (r) => r.discount ?? "-" },
            { header: "Pelanggan", cell: (r) => r._count.customers },
            {
              header: "Status",
              className: "ipos-status-column",
              cell: (r) => (
                <div className="ipos-status-cell">
                  <StatusBadge active={r.active} />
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
              ),
            },
            {
              header: "Aksi",
              className: "text-right",
              cell: (r) => (
                <RowActions>
                  {canUpdate && <EditLink href={`/grup/${r.id}/edit`} />}
                  {canDelete && (
                    <ActionForm action={submit} label="Hapus" iconOnly itemKind="Grup pelanggan" itemName={r.name}>
                      <input type="hidden" name="intent" value="delete" />
                      <input type="hidden" name="id" value={r.id} />
                    </ActionForm>
                  )}
                </RowActions>
              ),
            },
          ]}
        />
      )}
    </div>
  );
}

export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <AppShell
      active="/grup"
      title="Grup Pelanggan"
      description="Pengelompokan pelanggan dengan level harga dan diskon."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
