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
  const { user } = await requirePermission("emoney.view");
  const perms = user.role.permissions;
  const canCreate = can(perms, "emoney.create");
  const canUpdate = can(perms, "emoney.update");
  const canDelete = can(perms, "emoney.delete");

  const { q, page, edit } = readParams(await searchParams);
  if (formOnly) await requirePermission(edit ? "emoney.update" : "emoney.create");
  const where = q ? { name: { contains: q, mode: "insensitive" as const } } : {};
  const total = await prisma.eMoneyProduct.count({ where });
  const info = await pageInfo(total, page);
  const rows = await prisma.eMoneyProduct.findMany({
    where,
    include: { account: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    skip: info.skip,
    take: info.take,
  });
  const editing = edit && canUpdate ? await prisma.eMoneyProduct.findUnique({ where: { id: edit } }) : null;
  if (formOnly && edit && !editing)
    return (
      <div className="ipos-card ipos-card-body">
        Data tidak ditemukan atau tidak dapat diubah.{" "}
        <Link href="/emoney" className="ipos-link">
          Kembali ke daftar
        </Link>
      </div>
    );
  const accounts = await prisma.account.findMany({
    where: { isGroup: false, OR: [{ active: true }, { id: editing?.accountId ?? 0 }] },
    orderBy: { code: "asc" },
    take: 500,
  });

  return (
    <div className="flex flex-col gap-4">
      {formOnly && (canCreate || editing) && (
        <section className="ipos-card ipos-card-body">
          <h2 className="ipos-section-title">{editing ? "Ubah e-money" : "Tambah e-money"}</h2>
          <ActionForm action={submit} successHref="/emoney" label={editing ? "Simpan perubahan" : "Tambah"}>
            <div key={`${editing?.id ?? "baru"}-${total}`} className="flex flex-wrap gap-3">
              <input type="hidden" name="intent" value="save" />
              <input type="hidden" name="id" value={editing?.id ?? ""} />
              <Field label="Nama produk *">
                <input name="name" defaultValue={editing?.name ?? ""} maxLength={60} className={inputClass} />
              </Field>
              <Field label="Akun">
                <select name="accountId" defaultValue={editing?.accountId ?? ""} className={inputClass}>
                  <option value="">(Pembayaran E-Money di Setting Perkiraan)</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code} {a.name}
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
          basePath="/emoney"
          q={q}
          total={total}
          current={info.current}
          pages={info.pages}
          rows={rows}
          action={canCreate ? <AddLink href="/emoney/tambah" label="Tambah E-Money" /> : null}
          columns={[
            { header: "Nama", cell: (r) => r.name },
            { header: "Akun", cell: (r) => (r.account ? `${r.account.code} ${r.account.name}` : "Setting Perkiraan") },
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
                  {canUpdate && <EditLink href={`/emoney/${r.id}/edit`} />}
                  {canDelete && (
                    <ActionForm action={submit} label="Hapus" iconOnly itemKind="E-Money" itemName={r.name}>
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
    <AppShell active="/emoney" title="E-Money" description="Produk pembayaran uang elektronik.">
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
