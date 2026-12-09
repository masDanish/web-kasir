import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { requirePermission } from "@/lib/auth";
import { ACTIONS, MENUS } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { saveRole } from "./actions";

async function Isi() {
  await requirePermission("role.view");
  const roles = await prisma.role.findMany({ orderBy: { name: "asc" } });

  const fields = (r?: (typeof roles)[number]) => (
    <div key={JSON.stringify(r)} className="flex flex-col gap-2">
      <input type="hidden" name="id" value={r?.id ?? 0} />
      <input name="name" defaultValue={r?.name} placeholder="Nama role" className="rounded border p-2" />
      {MENUS.map((m) => (
        <div key={m} className="flex gap-3">
          <span className="w-24">{m}</span>
          {ACTIONS.map((a) => (
            <label key={a}>
              <input type="checkbox" name="permission" value={`${m}.${a}`}
                defaultChecked={r?.permissions.includes(`${m}.${a}`)} /> {a}
            </label>
          ))}
        </div>
      ))}
      {r && <label><input type="checkbox" name="remove" /> Hapus role ini</label>}
    </div>
  );

  return (
    <div className="flex flex-col gap-3">
      <ActionForm action={saveRole} label="Tambah">{fields()}</ActionForm>
      {roles.filter((r) => !r.permissions.includes("*")).map((r) => (
        <ActionForm key={r.id} action={saveRole} label="Simpan">{fields(r)}</ActionForm>
      ))}
    </div>
  );
}

export default function Page() {
  return (
    <main className="p-6">
      <h1 className="mb-4 text-2xl font-bold">Role dan hak akses</h1>
      <Suspense fallback={<p>Memuat...</p>}><Isi /></Suspense>
    </main>
  );
}