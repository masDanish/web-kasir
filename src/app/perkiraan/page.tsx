import Link from "next/link";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { requirePermission } from "@/lib/auth";
import { ACCOUNT_KEYS } from "@/lib/account-keys";
import { prisma } from "@/lib/prisma";
import { save } from "./actions";

export async function Isi({ formOnly = false }: { formOnly?: boolean }) {
  const { user, branch } = await requirePermission("perkiraan.view");
  const canUpdate = user.role.permissions.includes("*") || user.role.permissions.includes("perkiraan.update");
  if (formOnly) await requirePermission("perkiraan.update");
  const [mappings, accounts] = await Promise.all([
    prisma.accountMapping.findMany({ where: { branchId: branch.id }, include: { account: true } }),
    prisma.account.findMany({ where: { isGroup: false, active: true }, orderBy: { code: "asc" }, take: 1000 }),
  ]);
  const current = new Map(mappings.map((m) => [m.key, m.account]));
  const groups = [...new Set(ACCOUNT_KEYS.map((k) => k.group))];
  const filled = ACCOUNT_KEYS.filter((k) => current.has(k.key)).length;
  const table = (editable: boolean) => <div className="flex flex-col gap-4">
    <datalist id="daftar-akun-detail">{accounts.map((a) => <option key={a.id} value={a.code} label={a.name} />)}</datalist>
    {groups.map((g) => <section key={g} className="ipos-card ipos-card-body">
      <h2 className="mb-3 font-bold text-slate-800">{g}</h2>
      <div className="ipos-table-wrap"><table className="ipos-table"><thead><tr><th>Pengaturan</th><th>Kode</th><th>Akun terpilih</th></tr></thead><tbody>
        {ACCOUNT_KEYS.filter((k) => k.group === g).map((k) => { const acc = current.get(k.key); return <tr key={k.key}>
          <td>{k.label}</td><td className="font-mono text-xs">{k.key}</td><td>{editable ? <input name={`k_${k.key}`} list="daftar-akun-detail" defaultValue={acc?.code ?? ""} aria-label={`${g} ${k.label}`} placeholder="Cari kode akun" className="w-full max-w-xs rounded-lg border border-slate-200 px-3 py-2" /> : acc ? <span><strong>{acc.code}</strong> · {acc.name}</span> : <span className="text-slate-400">Belum diatur</span>}</td>
        </tr>; })}
      </tbody></table></div>
    </section>)}
  </div>;
  if (formOnly) return <div className="flex flex-col gap-3"><p className="text-sm text-slate-500">Cabang: {branch.name}. Terisi {filled} dari {ACCOUNT_KEYS.length} pengaturan.</p><ActionForm action={save} successHref="/perkiraan" label="Simpan seluruh pengaturan"><div key={mappings.map((m) => `${m.key}:${m.accountId}`).join("|")}>{table(true)}</div></ActionForm><Link href="/perkiraan" className="ipos-btn w-fit">Kembali ke daftar</Link></div>;
  return <div className="flex flex-col gap-4"><div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-slate-500">Cabang: {branch.name}. Terisi {filled} dari {ACCOUNT_KEYS.length} pengaturan.</p>{canUpdate && <Link href="/perkiraan/edit" className="ipos-btn ipos-btn-primary">Ubah pengaturan</Link>}</div>{table(false)}</div>;
}
export default function Page() { return <AppShell active="/perkiraan" title="Setting Perkiraan" description="Akun yang dipakai transaksi, diatur per cabang."><Suspense fallback={<div className="ipos-card ipos-card-body">Memuat pengaturan...</div>}><Isi /></Suspense></AppShell>; }
