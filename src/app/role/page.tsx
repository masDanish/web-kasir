import { Skeleton } from "@/components/skeleton";
import Link from "next/link";
import { Settings2 } from "lucide-react";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { ActionForm } from "@/components/action-form";
import { DataTable } from "@/components/data-table";
import { requirePermission } from "@/lib/auth";
import { ACTIONS, MENUS } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { saveRole } from "./actions";

export async function Isi({ formOnly = false, roleId }: { formOnly?: boolean; roleId?: string }) {
  const { user: actor } = await requirePermission("role.view");
  if (formOnly) await requirePermission(roleId ? "role.update" : "role.create");
  const roles = await prisma.role.findMany({ orderBy: { name: "asc" } });
  const editing = roleId ? roles.find((r) => r.id === Number(roleId)) : undefined;
  if (roleId && (!editing || editing.permissions.includes("*") || editing.id === actor.roleId)) return <div className="ipos-card ipos-card-body">Role tidak ditemukan atau tidak dapat diubah.</div>;
  const fields = (r?: (typeof roles)[number]) => <div className="w-full space-y-4">
    <input type="hidden" name="id" value={r?.id ?? 0} />
    <label className="ipos-field">Nama role<input name="name" defaultValue={r?.name} placeholder="Nama role" required /></label>
    <div className="ipos-table-wrap"><table className="ipos-table min-w-[680px]"><thead><tr><th>Modul</th>{ACTIONS.map((a)=><th key={a} className="text-center">{a}</th>)}</tr></thead><tbody>
      {MENUS.map((m) => <tr key={m}><td className="font-semibold">{m}</td>{ACTIONS.map((a) => <td key={a} className="text-center"><input type="checkbox" name="permission" value={`${m}.${a}`} defaultChecked={r?.permissions.includes(`${m}.${a}`)} /></td>)}</tr>)}
    </tbody></table></div>
    {r && <label className="flex items-center gap-2 text-sm text-red-700"><input type="checkbox" name="remove" /> Hapus role ini</label>}
  </div>;
  if (formOnly) return <section className="ipos-card ipos-card-body"><ActionForm action={saveRole} successHref="/role" label={editing ? "Simpan perubahan" : "Tambah role"}>{fields(editing)}</ActionForm><Link href="/role" className="ipos-btn mt-4">Kembali ke daftar</Link></section>;
  const rows = roles.filter((r) => !r.permissions.includes("*"));
  return <DataTable basePath="/role" q="" total={rows.length} current={1} pages={1} rows={rows} searchable={false} printable={false} paginated={false} toolbar={<Link href="/role/tambah" className="ipos-btn ipos-btn-primary">+ Tambah role</Link>} columns={[
    { header: "Nama role", cell: (r) => <strong>{r.name}</strong> },
    { header: "Jumlah izin", cell: (r) => r.permissions.length },
    { header: "Aksi", cell: (r) => <Link href={`/role/${r.id}/edit`} className="ipos-icon-btn ipos-table-action-button" aria-label="Atur hak akses" title="Atur hak akses"><Settings2 size={16}/></Link> },
  ]} />;
}
export default function Page() { return <AppShell active="/role" title="Role & Hak Akses" description="Tentukan izin lihat, tambah, ubah, dan hapus per modul."><Suspense fallback={<Skeleton />}><Isi /></Suspense></AppShell>; }
