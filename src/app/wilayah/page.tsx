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
  const { user } = await requirePermission("wilayah.view");
  const perms = user.role.permissions;
  const canCreate = can(perms, "wilayah.create");
  const canUpdate = can(perms, "wilayah.update");
  const canDelete = can(perms, "wilayah.delete");

  const { q, page, edit } = readParams(await searchParams);
  if (formOnly) await requirePermission(edit ? "wilayah.update" : "wilayah.create");
  const like = { contains: q, mode: "insensitive" as const };
  const where = q ? { OR: [{ name: like }, { parent: { name: like } }] } : {};
  const total = await prisma.region.count({ where });
  const info = await pageInfo(total, page);
  const rows = await prisma.region.findMany({
    where,
    include: { parent: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    skip: info.skip,
    take: info.take,
  });
  const editing = edit && canUpdate ? await prisma.region.findUnique({ where: { id: edit } }) : null;
  if (formOnly && edit && !editing)
    return (
      <div className="ipos-card ipos-card-body">
        Data tidak ditemukan atau tidak dapat diubah.{" "}
        <Link href="/wilayah" className="ipos-link">
          Kembali ke daftar
        </Link>
      </div>
    );
  const parents = await prisma.region.findMany({
    where: { parentId: null, active: true, id: { not: editing?.id ?? 0 } },
    orderBy: { name: "asc" },
  });

  return (
    <div className="flex flex-col gap-4">
      {formOnly && (canCreate || editing) && (
        <section className="ipos-card ipos-card-body">
          <h2 className="ipos-section-title">{editing ? "Ubah wilayah" : "Tambah wilayah"}</h2>
          <ActionForm action={submit} successHref="/wilayah" label={editing ? "Simpan perubahan" : "Tambah"}>
            <div key={`${editing?.id ?? "baru"}-${total}`} className="flex flex-wrap gap-3">
              <input type="hidden" name="intent" value="save" />
              <input type="hidden" name="id" value={editing?.id ?? ""} />
              <Field label="Nama *">
                <input name="name" defaultValue={editing?.name ?? ""} maxLength={60} className={inputClass} />
              </Field>
              <Field label="Induk (kosong = wilayah utama)">
                <select name="parentId" defaultValue={editing?.parentId ?? ""} className={inputClass}>
                  <option value="">(Wilayah utama)</option>
                  {parents.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          </ActionForm>
        </section>
      )}

      {!formOnly && (
        <DataTable
          basePath="/wilayah"
          q={q}
          total={total}
          current={info.current}
          pages={info.pages}
          rows={rows}
          action={canCreate ? <AddLink href="/wilayah/tambah" label="Tambah Wilayah" /> : null}
          columns={[
            { header: "Nama", cell: (r) => r.name },
            { header: "Induk", cell: (r) => r.parent?.name ?? "-" },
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
                  {canUpdate && <EditLink href={`/wilayah/${r.id}/edit`} />}
                  {canDelete && (
                    <ActionForm action={submit} label="Hapus" iconOnly itemKind="Wilayah" itemName={r.name}>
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
    <AppShell active="/wilayah" title="Wilayah" description="Wilayah dan sub wilayah pelanggan.">
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
