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
  const { user, branch } = await requirePermission("gudang.view");
  const perms = user.role.permissions;
  const canCreate = can(perms, "gudang.create");
  const canUpdate = can(perms, "gudang.update");
  const canDelete = can(perms, "gudang.delete");

  const { q, page, edit } = readParams(await searchParams);
  if (formOnly) await requirePermission(edit ? "gudang.update" : "gudang.create");
  const like = (v: string) => ({ contains: v, mode: "insensitive" as const });
  const where = {
    branchId: branch.id, // batas cabang
    isTransit: false,
    ...(q ? { OR: [{ code: like(q) }, { name: like(q) }, { address: like(q) }] } : {}),
  };

  const total = await prisma.warehouse.count({ where });
  const info = await pageInfo(total, page);
  const rows = await prisma.warehouse.findMany({
    where,
    orderBy: [{ name: "asc" }, { id: "asc" }],
    skip: info.skip,
    take: info.take,
  });
  const editing =
    edit && canUpdate
      ? await prisma.warehouse.findFirst({ where: { id: edit, branchId: branch.id, isTransit: false } })
      : null;
  if (formOnly && edit && !editing)
    return (
      <div className="ipos-card ipos-card-body">
        Data tidak ditemukan atau tidak dapat diubah.{" "}
        <Link href="/gudang" className="ipos-link">
          Kembali ke daftar
        </Link>
      </div>
    );

  return (
    <div className="flex flex-col gap-4">
      <p>Cabang: {branch.name}</p>
      {formOnly && (canCreate || editing) && (
        <section className="ipos-card ipos-card-body">
          <h2 className="ipos-section-title">{editing ? `Ubah gudang ${editing.code}` : "Tambah gudang"}</h2>
          <ActionForm action={submit} successHref="/gudang" label={editing ? "Simpan perubahan" : "Tambah"}>
            <div key={`${editing?.id ?? "baru"}-${total}`} className="grid gap-3 md:grid-cols-3">
              <input type="hidden" name="intent" value="save" />
              <input type="hidden" name="id" value={editing?.id ?? ""} />
              <Field label="Kode *">
                <input
                  name="code"
                  defaultValue={editing?.code ?? ""}
                  readOnly={!!editing}
                  maxLength={20}
                  className={inputClass}
                />
              </Field>
              <Field label="Nama *">
                <input name="name" defaultValue={editing?.name ?? ""} maxLength={100} className={inputClass} />
              </Field>
              <Field label="Telepon">
                <input name="phone" defaultValue={editing?.phone ?? ""} maxLength={30} className={inputClass} />
              </Field>
              <Field label="Fax">
                <input name="fax" defaultValue={editing?.fax ?? ""} maxLength={30} className={inputClass} />
              </Field>
              <Field label="Alamat">
                <textarea
                  name="address"
                  defaultValue={editing?.address ?? ""}
                  maxLength={300}
                  rows={2}
                  className={inputClass}
                />
              </Field>
            </div>
          </ActionForm>
        </section>
      )}

      {!formOnly && (
        <DataTable
          basePath="/gudang"
          q={q}
          total={total}
          current={info.current}
          pages={info.pages}
          rows={rows}
          action={canCreate ? <AddLink href="/gudang/tambah" label="Tambah Gudang" /> : null}
          columns={[
            { header: "Kode", cell: (r) => r.code },
            { header: "Nama", cell: (r) => r.name },
            { header: "Alamat", cell: (r) => r.address ?? "-" },
            { header: "Telepon", cell: (r) => r.phone ?? "-" },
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
                  {canUpdate && <EditLink href={`/gudang/${r.id}/edit`} />}
                  {canDelete && (
                    <ActionForm action={submit} label="Hapus" iconOnly itemKind="Gudang" itemName={r.name}>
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
    <AppShell active="/gudang" title="Gudang" description="Gudang pada cabang yang sedang dipilih.">
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
