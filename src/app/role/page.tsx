import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { ActionForm } from "@/components/action-form";
import { requirePermission } from "@/lib/auth";
import { ACTIONS, MENUS } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { saveRole } from "./actions";

async function Isi() {
  await requirePermission("role.view");
  const roles = await prisma.role.findMany({ orderBy: { name: "asc" } });
  const fields = (r?: (typeof roles)[number]) => (
    <div key={JSON.stringify(r)} className="w-full">
      <input type="hidden" name="id" value={r?.id ?? 0} />
      <label className="ipos-field mb-3">Nama role<input name="name" defaultValue={r?.name} placeholder="Nama role" required /></label>
      <div className="ipos-table-wrap"><table className="ipos-table"><thead><tr><th>MODUL</th>{ACTIONS.map((a)=><th key={a}>{a.toUpperCase()}</th>)}</tr></thead><tbody>
        {MENUS.map((m) => <tr key={m}><td className="font-semibold">{m}</td>{ACTIONS.map((a) => <td key={a}><input type="checkbox" name="permission" value={`${m}.${a}`} defaultChecked={r?.permissions.includes(`${m}.${a}`)} /></td>)}</tr>)}
      </tbody></table></div>
      {r && <label className="flex items-center gap-2 mt-3 text-xs text-red-700"><input type="checkbox" name="remove" /> Hapus role ini</label>}
    </div>
  );
  return <>
    <section className="ipos-card mb-4"><div className="ipos-card-title">Tambah role</div><div className="ipos-card-body"><ActionForm action={saveRole} label="Tambah role">{fields()}</ActionForm></div></section>
    <section className="ipos-card"><div className="ipos-card-title">Daftar role dan hak akses</div><div className="ipos-card-body ipos-panel-list">
      {roles.filter((r) => !r.permissions.includes("*")).map((r) => <div className="ipos-panel-row" key={r.id}><ActionForm action={saveRole} label="Simpan perubahan">{fields(r)}</ActionForm></div>)}
      {!roles.length && <p className="ipos-muted">Belum ada role tambahan.</p>}
    </div></section>
  </>;
}
export default function Page() {
  return <AppShell active="/role" title="Role & Hak Akses" description="Tentukan izin lihat, tambah, ubah, dan hapus per modul."><Suspense fallback={<div className="ipos-card ipos-card-body">Memuat role...</div>}><Isi /></Suspense></AppShell>;
}
