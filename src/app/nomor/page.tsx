import Link from "next/link";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { requirePermission } from "@/lib/auth";
import { defaultFormat, TYPES } from "@/lib/numbering";
import { prisma } from "@/lib/prisma";

async function Isi() {
  const { branch, user } = await requirePermission("nomor.view");
  const saved = await prisma.numberFormat.findMany({ where: { branchId: branch.id } });
  const canUpdate = user.role.permissions.includes("*") || user.role.permissions.includes("nomor.update");
  return <section className="ipos-card ipos-card-body flex flex-col gap-4">
    <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-slate-500">Format nomor transaksi untuk cabang <strong>{branch.name}</strong>.</p>{canUpdate && <Link href="/nomor/edit" className="ipos-btn ipos-btn-primary">Ubah format</Link>}</div>
    <div className="ipos-table-wrap"><table className="ipos-table"><thead><tr><th>Jenis transaksi</th><th>Pola nomor</th><th>Jumlah digit</th><th>Reset nomor</th></tr></thead><tbody>
      {TYPES.map(([code,label]) => { const f = saved.find((s) => s.code === code) ?? defaultFormat(code); return <tr key={code}><td className="font-semibold">{label}</td><td className="font-mono">{f.pattern}</td><td>{f.digits}</td><td>{f.reset === "MONTHLY" ? "Bulanan" : f.reset === "YEARLY" ? "Tahunan" : "Tidak diulang"}</td></tr>; })}
    </tbody></table></div>
  </section>;
}
export default function Page() { return <AppShell active="/nomor" title="Nomor Transaksi" description="Atur format penomoran dokumen untuk cabang aktif."><Suspense fallback={<div className="ipos-card ipos-card-body">Memuat format nomor...</div>}><Isi /></Suspense></AppShell>; }
