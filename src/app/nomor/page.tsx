import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { ActionForm } from "@/components/action-form";
import { requirePermission } from "@/lib/auth";
import { defaultFormat, TYPES } from "@/lib/numbering";
import { prisma } from "@/lib/prisma";
import { saveFormat } from "./actions";

async function Isi() {
  const { branch } = await requirePermission("nomor.view");
  const saved = await prisma.numberFormat.findMany({ where: { branchId: branch.id } });
  return <section className="ipos-card">
    <div className="ipos-card-title">Format nomor transaksi · {branch.name}</div>
    <div className="ipos-card-body ipos-panel-list">
      {TYPES.map(([code,label]) => {
        const f = saved.find((s) => s.code === code) ?? defaultFormat(code);
        return <div className="ipos-panel-row" key={code}>
          <ActionForm action={saveFormat} label="Simpan">
            <div className="ipos-form-grid w-full">
              <input type="hidden" name="code" value={code} />
              <label className="ipos-field">Jenis transaksi<strong className="text-sm text-slate-800">{label}</strong></label>
              <label className="ipos-field">Pola nomor<input name="pattern" defaultValue={f.pattern} aria-label={`Pola ${label}`} /></label>
              <label className="ipos-field">Jumlah digit<input name="digits" type="number" min={3} max={10} defaultValue={f.digits} /></label>
              <label className="ipos-field">Reset nomor<select name="reset" defaultValue={f.reset}><option value="MONTHLY">Bulanan</option><option value="YEARLY">Tahunan</option><option value="NEVER">Tidak diulang</option></select></label>
            </div>
          </ActionForm>
        </div>;
      })}
    </div>
  </section>;
}
export default function Page() {
  return <AppShell active="/nomor" title="Nomor Transaksi" description="Atur format penomoran dokumen untuk cabang aktif."><Suspense fallback={<div className="ipos-card ipos-card-body">Memuat format nomor...</div>}><Isi /></Suspense></AppShell>;
}
