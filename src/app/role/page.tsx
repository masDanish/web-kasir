import { Skeleton } from "@/components/skeleton";
import Link from "next/link";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { ActionForm } from "@/components/action-form";
import { DataTable } from "@/components/data-table";
import { AddLink } from "@/components/page-intro";
import { EditLink, RowActions } from "@/components/row-actions";
import { requirePermission } from "@/lib/core/auth";
import { ACTIONS, MENUS } from "@/lib/core/permissions";
import { prisma } from "@/lib/core/prisma";
import { saveRole } from "./actions";

export async function Isi({ formOnly = false, roleId }: { formOnly?: boolean; roleId?: string }) {
  const { user: actor } = await requirePermission("role.view");
  if (formOnly) await requirePermission(roleId ? "role.update" : "role.create");
  const roles = await prisma.role.findMany({ orderBy: { name: "asc" } });
  const editing = roleId ? roles.find((r) => r.id === Number(roleId)) : undefined;
  if (roleId && (!editing || editing.permissions.includes("*") || editing.id === actor.roleId))
    return <div className="ipos-card ipos-card-body">Role tidak ditemukan atau tidak dapat diubah.</div>;
  const fields = (r?: (typeof roles)[number]) => (
    <div className="w-full space-y-4">
      <input type="hidden" name="id" value={r?.id ?? 0} />
      <label className="ipos-field">
        Nama role
        <input name="name" defaultValue={r?.name} placeholder="Nama role" required />
      </label>
      <div className="ipos-table-wrap">
        <table className="ipos-table">
          <thead>
            <tr>
              <th>Modul</th>
              {ACTIONS.map((a) => (
                <th key={a} className="text-center">
                  {a}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {MENUS.map((m) => (
              <tr key={m}>
                <td className="font-semibold">{m}</td>
                {ACTIONS.map((a) => (
                  <td key={a} className="text-center">
                    <input
                      type="checkbox"
                      name="permission"
                      value={`${m}.${a}`}
                      defaultChecked={r?.permissions.includes(`${m}.${a}`)}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {r && (
        <label className="ipos-check ipos-check-danger">
          <input type="checkbox" name="remove" /> Hapus role ini
        </label>
      )}
    </div>
  );
  if (formOnly)
    return (
      <section className="ipos-card ipos-card-body">
        <ActionForm action={saveRole} successHref="/role" label={editing ? "Simpan perubahan" : "Tambah role"}>
          {fields(editing)}
        </ActionForm>
        <Link href="/role" className="ipos-btn mt-4">
          Kembali ke daftar
        </Link>
      </section>
    );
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
      action={<AddLink href="/role/tambah" label="Tambah Role" />}
      columns={[
        { header: "Nama role", cell: (r) => r.name },
        { header: "Jumlah izin", cell: (r) => `${r.permissions.length} izin` },
        {
          header: "Aksi",
          className: "text-right",
          cell: (r) => (
            <RowActions>
              <EditLink href={`/role/${r.id}/edit`} label="Atur hak akses" />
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
      description="Tentukan izin lihat, tambah, ubah, dan hapus per modul."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi />
      </Suspense>
    </AppShell>
  );
}
