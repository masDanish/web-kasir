import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { requirePermission } from "@/lib/auth";
import { defaultFormat, TYPES } from "@/lib/numbering";
import { prisma } from "@/lib/prisma";
import { saveFormat } from "./actions";

async function Isi() {
  const { branch } = await requirePermission("nomor.view");
  const saved = await prisma.numberFormat.findMany({ where: { branchId: branch.id } });

  return (
    <div className="flex flex-col gap-3">
      <p>Cabang: {branch.name}</p>
      {TYPES.map(([code, label]) => {
        const f = saved.find((s) => s.code === code) ?? defaultFormat(code);
        return (
          <ActionForm key={code} action={saveFormat} label="Simpan">
            <div key={JSON.stringify(f)} className="flex flex-wrap items-center gap-3">
              <strong className="w-40">{label}</strong>
              <input type="hidden" name="code" value={code} />
              <input name="pattern" defaultValue={f.pattern} aria-label={`Pola ${label}`}
                className="w-80 rounded border p-2 font-mono" />
              <input name="digits" type="number" min={3} max={10} defaultValue={f.digits}
                aria-label="Digit" className="w-20 rounded border p-2" />
              <select name="reset" defaultValue={f.reset} aria-label="Ulang" className="rounded border p-2">
                <option value="MONTHLY">Bulanan</option>
                <option value="YEARLY">Tahunan</option>
                <option value="NEVER">Tidak diulang</option>
              </select>
            </div>
          </ActionForm>
        );
      })}
    </div>
  );
}

export default function Page() {
  return (
    <main className="p-6">
      <h1 className="mb-4 text-2xl font-bold">Nomor transaksi</h1>
      <Suspense fallback={<p>Memuat...</p>}><Isi /></Suspense>
    </main>
  );
}