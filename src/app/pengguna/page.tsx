import { Skeleton } from "@/components/skeleton";
import Link from "next/link";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { ActionForm } from "@/components/action-form";
import { DataTable } from "@/components/data-table";
import { AddLink } from "@/components/page-intro";
import { EditLink, RowActions } from "@/components/row-actions";
import { StatusBadge } from "@/components/status-badge";
import { can, requirePermission } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";
import { mayGive } from "@/lib/core/limits";
import { deleteUser, saveUser } from "./actions";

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
    prisma.role.findMany({ orderBy: { name: "asc" } }).then((list) => list.filter((r) => mayGive(actor.role, r))),
    prisma.branch.findMany({ where: all ? {} : mine, orderBy: { name: "asc" } }),
  ]);
  const editing = userId ? users.find((u) => u.id === Number(userId)) : undefined;
  if (userId && (!editing || editing.id === actor.id))
    return <div className="ipos-card ipos-card-body">Pengguna tidak ditemukan atau tidak dapat diubah.</div>;
  const fields = (u?: (typeof users)[number]) => (
    <div className="ipos-form-grid w-full">
      <input type="hidden" name="id" value={u?.id ?? 0} />
      <label className="ipos-field">
        User ID
        <input name="username" defaultValue={u?.username} placeholder="Dipakai untuk masuk" required readOnly={!!u} />
        {u && <small className="ipos-muted font-normal">Tidak bisa diubah.</small>}
      </label>
      <label className="ipos-field">
        Nama user
        <input name="fullName" defaultValue={u?.fullName ?? ""} maxLength={60} placeholder="Nama lengkap (opsional)" />
      </label>
      <label className="ipos-field">
        Password
        <input
          name="password"
          type="password"
          placeholder={u ? "Password baru (opsional)" : "Password"}
          autoComplete="new-password"
          required={!u}
        />
      </label>
      <label className="ipos-field">
        Konfirmasi password
        <input
          name="confirm"
          type="password"
          placeholder={u ? "Ulangi password baru" : "Ulangi password"}
          autoComplete="new-password"
          required={!u}
        />
      </label>
      <label className="ipos-field">
        Kelompok user (role)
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
      <label className="ipos-field">
        Login cabang
        <select name="loginGeneral" defaultValue={u?.loginGeneral ? "on" : ""}>
          <option value="">Memilih dari cabang yang boleh diakses</option>
          <option value="on">Sesuai Pengaturan Umum</option>
        </select>
      </label>
      <label className="ipos-check">
        <input type="checkbox" name="shiftLogin" defaultChecked={u?.shiftLogin} /> Login dengan shift (langsung diminta
        membuka shift kasir)
      </label>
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
  const mayAdd = can(actor.role.permissions, "user.create");
  const mayEdit = can(actor.role.permissions, "user.update");
  const mayDelete = can(actor.role.permissions, "user.delete");
  const rows = users;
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
      action={mayAdd && <AddLink href="/pengguna/tambah" label="Tambah Pengguna" />}
      columns={[
        { header: "User ID", cell: (u) => (u.id === actor.id ? `${u.username} (Anda)` : u.username) },
        { header: "Nama User", cell: (u) => u.fullName ?? "-" },
        {
          header: "Cabang",
          cell: (u) =>
            branches
              .filter((b) => u.branches.some((x) => x.branchId === b.id))
              .map((b) => b.code)
              .join(", ") || "-",
        },
        { header: "Akses", cell: (u) => u.role.name },
        {
          header: "Status",
          className: "ipos-status-column",
          cell: (u) => (
            <div className="ipos-status-cell">
              <StatusBadge active={u.active} />
              {mayEdit && u.id !== actor.id && (
                <ActionForm
                  action={saveUser}
                  label={u.active ? "Nonaktifkan" : "Aktifkan"}
                  switchToggle
                  active={u.active}
                >
                  <input type="hidden" name="intent" value="toggle" />
                  <input type="hidden" name="id" value={u.id} />
                </ActionForm>
              )}
            </div>
          ),
        },
        {
          header: "Aksi",
          className: "text-right",
          cell: (u) => (
            <RowActions>
              {mayEdit && u.id !== actor.id && (
                <EditLink href={`/pengguna/${u.id}/edit`} label={`Ubah ${u.username}`} />
              )}
              {mayDelete && u.id !== actor.id && (
                <ActionForm action={deleteUser} label="Hapus" iconOnly itemKind="Pengguna" itemName={u.username}>
                  <input type="hidden" name="id" value={u.id} />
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
    <AppShell active="/pengguna" title="Pengguna" description="Kelola akun, peran, dan akses cabang.">
      <Suspense fallback={<Skeleton />}>
        <Isi />
      </Suspense>
    </AppShell>
  );
}
