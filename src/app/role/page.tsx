import { Skeleton } from "@/components/skeleton";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { ActionForm } from "@/components/action-form";
import { DataTable } from "@/components/data-table";
import { AddLink } from "@/components/page-intro";
import { EditLink, RowActions } from "@/components/row-actions";
import { can, requirePermission } from "@/lib/core/auth";
import { mayGive, START_CASHIER } from "@/lib/core/limits";
import { prisma } from "@/lib/core/prisma";
import { deleteRole, saveRole } from "./actions";
import { RoleFields } from "./role-form";

export async function Isi({ formOnly = false, roleId }: { formOnly?: boolean; roleId?: string }) {
  const { user: actor } = await requirePermission("role.view");
  if (formOnly) await requirePermission(roleId ? "role.update" : "role.create");
  const roles = await prisma.role.findMany({
    orderBy: { name: "asc" },
    include: { _count: { select: { users: true } } },
  });
  // role Admin, role sendiri, dan role yang haknya melebihi milik sendiri tidak bisa diubah
  const editable = (r: (typeof roles)[number]) =>
    !r.permissions.includes("*") && r.id !== actor.roleId && mayGive(actor.role, r);

  if (formOnly) {
    const editing = roleId ? roles.find((r) => r.id === Number(roleId)) : undefined;
    if (roleId && (!editing || !editable(editing)))
      return <div className="ipos-card ipos-card-body">Role tidak ditemukan atau tidak dapat diubah.</div>;
    const own = actor.role.ledgerAccounts;
    const accounts = await prisma.account.findMany({
      where: { isGroup: false, ...(own.length > 0 && { id: { in: own } }) },
      orderBy: { code: "asc" },
      select: { id: true, code: true, name: true },
    });
    return (
      <section className="ipos-card ipos-card-body">
        <ActionForm
          action={saveRole}
          successHref="/role"
          label={editing ? "Simpan perubahan" : "Tambah role"}
          cancelHref="/role"
          cancelLabel="Batal"
        >
          <RoleFields role={editing} accounts={accounts} />
        </ActionForm>
      </section>
    );
  }

  const mine = actor.role.permissions;
  const rows = roles.filter((r) => !r.permissions.includes("*"));
  return (
    <DataTable
      basePath="/role"
      q=""
      total={rows.length}
      current={1}
      pages={1}
      rows={rows}
      searchable={false}
      printable={false}
      paginated={false}
      action={can(mine, "role.create") ? <AddLink href="/role/tambah" label="Tambah Role" /> : null}
      columns={[
        { header: "Nama kelompok", cell: (r) => r.name },
        { header: "Pengguna", cell: (r) => `${r._count.users} pengguna` },
        { header: "Hak", cell: (r) => `${r.permissions.length} izin` },
        {
          header: "Batasan",
          cell: (r) => {
            const n = r.limits.filter((l) => l !== START_CASHIER).length;
            return n === 0 ? "Tanpa batasan" : `${n} batasan`;
          },
        },
        {
          header: "Aksi",
          className: "text-right",
          cell: (r) => (
            <RowActions>
              {editable(r) && can(mine, "role.update") && (
                <EditLink href={`/role/${r.id}/edit`} label={`Atur hak akses ${r.name}`} />
              )}
              {editable(r) && can(mine, "role.delete") && (
                <ActionForm action={deleteRole} label="Hapus" iconOnly itemKind="Role" itemName={r.name}>
                  <input type="hidden" name="id" value={r.id} />
                </ActionForm>
              )}
            </RowActions>
          ),
        },
      ]}
    />
  );
}
export default function Page() {
  return (
    <AppShell
      active="/role"
      title="Role & Hak Akses"
      description="Kelompok akses user: hak buka, baru, ubah, dan hapus per modul, serta batasan di transaksi dan kasir."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi />
      </Suspense>
    </AppShell>
  );
}
