import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { ActionForm } from "@/components/action-form";
import { requirePermission } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { saveUser } from "./actions";

async function Isi() {
  const { user: actor } = await requirePermission("user.view");
  const all = actor.role.permissions.includes("*");
  const mine = { users: { some: { userId: actor.id } } };
  const [users, roles, branches] = await Promise.all([
    prisma.user.findMany({ where: all ? {} : { branches: { some: { branch: mine } } }, include: { branches: true, role: true }, orderBy: { username: "asc" } }),
    prisma.role.findMany({ orderBy: { name: "asc" } }),
    prisma.branch.findMany({ where: all ? {} : mine }),
  ]);
  const fields = (u?: (typeof users)[number]) => (
    <div key={JSON.stringify(u)} className="ipos-form-grid w-full">
      <input type="hidden" name="id" value={u?.id ?? 0} />
      <label className="ipos-field">Username<input name="username" defaultValue={u?.username} placeholder="Username" required={!u} /></label>
      <label className="ipos-field">Password<input name="password" type="password" placeholder={u ? "Password baru (opsional)" : "Password"} required={!u} /></label>
      <label className="ipos-field">Role<select name="roleId" defaultValue={u?.roleId ?? roles[0]?.id}>{roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
      <div className="ipos-field"><span>Akses cabang</span><div className="flex flex-wrap gap-3">{branches.map((b) => <label key={b.id} className="flex items-center gap-1"><input type="checkbox" name="branchId" value={b.id} defaultChecked={u?.branches.some((x) => x.branchId === b.id)} />{b.code}</label>)}</div></div>
      {u && <label className="flex items-center gap-2 text-xs"><input type="checkbox" name="active" defaultChecked={u.active} /> Akun aktif</label>}
    </div>
  );
  return <>
    <section className="ipos-card mb-4"><div className="ipos-card-title">Tambah pengguna</div><div className="ipos-card-body"><ActionForm action={saveUser} label="Tambah pengguna">{fields()}</ActionForm></div></section>
    <section className="ipos-card"><div className="ipos-card-title">Daftar pengguna</div><div className="ipos-card-body ipos-panel-list">
      {users.map((u) => <div className="ipos-panel-row" key={u.id}>
        <div className="flex justify-between items-center mb-3"><strong>{u.username}</strong><span className="ipos-muted text-xs">{u.role.name} · {u.active ? "Aktif" : "Nonaktif"}</span></div>
        <ActionForm action={saveUser} label="Simpan perubahan">{fields(u)}</ActionForm>
      </div>)}
      {!users.length && <p className="ipos-muted">Belum ada pengguna pada cabang ini.</p>}
    </div></section>
  </>;
}
export default function Page() {
  return <AppShell active="/pengguna" title="Pengguna" description="Kelola akun, peran, dan akses cabang."><Suspense fallback={<div className="ipos-card ipos-card-body">Memuat pengguna...</div>}><Isi /></Suspense></AppShell>;
}
