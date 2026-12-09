import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { requirePermission } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { saveUser } from "./actions";

async function Isi() {
  const { user: actor } = await requirePermission("user.view");
  const all = actor.role.permissions.includes("*");
  const mine = { users: { some: { userId: actor.id } } };

  const [users, roles, branches] = await Promise.all([
    prisma.user.findMany({
      where: all ? {} : { branches: { some: { branch: mine } } },
      include: { branches: true },
      orderBy: { username: "asc" },
    }),
    prisma.role.findMany({ orderBy: { name: "asc" } }),
    prisma.branch.findMany({ where: all ? {} : mine }),
  ]);

  const fields = (u?: (typeof users)[number]) => (
    <div key={JSON.stringify(u)} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="id" value={u?.id ?? 0} />
      {u ? (
        <strong className="w-32">{u.username}</strong>
      ) : (
        <input name="username" placeholder="Username" required className="rounded border p-2" />
      )}
      <input name="password" type="password" placeholder={u ? "Password baru (opsional)" : "Password"}
        required={!u} className="rounded border p-2" />
      <select name="roleId" defaultValue={u?.roleId} aria-label="Role" className="rounded border p-2">
        {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
      </select>
      {branches.map((b) => (
        <label key={b.id}>
          <input type="checkbox" name="branchId" value={b.id}
            defaultChecked={u?.branches.some((x) => x.branchId === b.id)} /> {b.code}
        </label>
      ))}
      {u && <label><input type="checkbox" name="active" defaultChecked={u.active} /> Aktif</label>}
    </div>
  );

  return (
    <div className="flex flex-col gap-3">
      <h2 className="font-bold">Tambah user</h2>
      <ActionForm action={saveUser} label="Tambah">{fields()}</ActionForm>
      <h2 className="font-bold">Daftar user</h2>
      {users.map((u) => (
        <ActionForm key={u.id} action={saveUser} label="Simpan">{fields(u)}</ActionForm>
      ))}
    </div>
  );
}

export default function Page() {
  return (
    <main className="p-6">
      <h1 className="mb-4 text-2xl font-bold">Pengguna</h1>
      <Suspense fallback={<p>Memuat...</p>}><Isi /></Suspense>
    </main>
  );
}