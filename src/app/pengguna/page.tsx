import { Skeleton } from "@/components/skeleton";
import Link from "next/link";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { ActionForm } from "@/components/action-form";
import { DataTable } from "@/components/data-table";
import { AddLink } from "@/components/page-intro";
import { EditLink, RowActions } from "@/components/row-actions";
import { StatusBadge } from "@/components/status-badge";
import { requirePermission } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";
import { saveUser } from "./actions";

export async function Isi({ formOnly = false, userId }: { formOnly?: boolean; userId?: string }) {
  const { user: actor } = await requirePermission("user.view");
  if (formOnly) await requirePermission(userId ? "user.update" : "user.create");
  const all = actor.role.permissions.includes("*");
  const mine = { users: { some: { userId: actor.id } } };
  const [users, roles, branches] = await Promise.all([
    prisma.user.findMany({
      where: all ? {} : { branches: { some: { branch: mine } } },
      include: { branches: true, role: true },
      orderBy: { username: "asc" },
    }),
    prisma.role.findMany({ orderBy: { name: "asc" } }),
    prisma.branch.findMany({ where: all ? {} : mine, orderBy: { name: "asc" } }),
  ]);
  const editing = userId ? users.find((u) => u.id === Number(userId)) : undefined;
  if (userId && (!editing || editing.id === actor.id))
    return <div className="ipos-card ipos-card-body">Pengguna tidak ditemukan atau tidak dapat diubah.</div>;
  const fields = (u?: (typeof users)[number]) => (
    <div className="ipos-form-grid w-full">
      <input type="hidden" name="id" value={u?.id ?? 0} />
      <label className="ipos-field">
        Username
        <input name="username" defaultValue={u?.username} placeholder="Username" required={!u} />
      </label>
      <label className="ipos-field">
        Password
        <input
          name="password"
          type="password"
          placeholder={u ? "Password baru (opsional)" : "Password"}
          required={!u}
        />
      </label>
      <label className="ipos-field">
        Role
        <select name="roleId" defaultValue={u?.roleId ?? roles[0]?.id}>
          {roles.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
      </label>
      <div className="ipos-field">
        <span>Akses cabang</span>
        <div className="flex flex-wrap gap-3">
          {branches.map((b) => (
            <label key={b.id} className="ipos-check">
              <input
                type="checkbox"
                name="branchId"
                value={b.id}
                defaultChecked={u?.branches.some((x) => x.branchId === b.id)}
              />
              {b.code} · {b.name}
            </label>
          ))}
        </div>
      </div>
      {u && (
        <label className="ipos-check">
          <input type="checkbox" name="active" defaultChecked={u.active} /> Akun aktif
        </label>
      )}
    </div>
  );
  if (formOnly)
    return (
      <section className="ipos-card ipos-card-body">
        <ActionForm action={saveUser} successHref="/pengguna" label={editing ? "Simpan perubahan" : "Tambah pengguna"}>
          {fields(editing)}
        </ActionForm>
        <Link href="/pengguna" className="ipos-btn mt-4">
          Kembali ke daftar
        </Link>
      </section>
    );
  const rows = users.filter((u) => u.id !== actor.id);
  return (
    <DataTable
      basePath="/pengguna"
      q=""
      total={rows.length}
      current={1}
      pages={1}
      rows={rows}
      searchable={false}
      printable={false}
      paginated={false}
      action={<AddLink href="/pengguna/tambah" label="Tambah Pengguna" />}
      columns={[
        { header: "Username", cell: (u) => u.username },
        { header: "Role", cell: (u) => u.role.name },
        { header: "Cabang", cell: (u) => `${u.branches.length} cabang` },
        {
          header: "Status",
          className: "ipos-status-column",
          cell: (u) => (
            <div className="ipos-status-cell">
              <StatusBadge active={u.active} />
              <ActionForm
                action={saveUser}
                label={u.active ? "Nonaktifkan" : "Aktifkan"}
                switchToggle
                active={u.active}
              >
                <input type="hidden" name="intent" value="toggle" />
                <input type="hidden" name="id" value={u.id} />
              </ActionForm>
            </div>
          ),
        },
        {
          header: "Aksi",
          className: "text-right",
          cell: (u) => (
            <RowActions>
              <EditLink href={`/pengguna/${u.id}/edit`} label={`Ubah ${u.username}`} />
            </RowActions>
          ),
        },
      ]}
    />
  );
}
export default function Page() {
  return (
    <AppShell active="/pengguna" title="Pengguna" description="Kelola akun, peran, dan akses cabang.">
      <Suspense fallback={<Skeleton />}>
        <Isi />
      </Suspense>
    </AppShell>
  );
}
