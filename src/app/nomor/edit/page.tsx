import { Skeleton } from "@/components/skeleton";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { ActionForm } from "@/components/action-form";
import { requirePermission } from "@/lib/core/auth";
import { defaultFormat, TYPES } from "@/lib/core/numbering";
import { prisma } from "@/lib/core/prisma";
import { AUTO_CODES, AUTO_KINDS, MAX_LAST_NO, readAutoFormats } from "@/lib/core/auto-code";
import { saveFormat, saveMasterFormat } from "../actions";
import Link from "next/link";

async function Isi() {
  const { branch } = await requirePermission("nomor.update");
  const saved = await prisma.numberFormat.findMany({ where: { branchId: branch.id } });
  const auto = await readAutoFormats(prisma);
  return (
    <div className="flex flex-col gap-4">
      <p className="ipos-muted">
        Perbarui format nomor untuk cabang <strong>{branch.name}</strong>. Simpan setiap jenis transaksi setelah selesai
        mengubahnya.
      </p>
      {TYPES.map(([code, label]) => {
        const f = saved.find((s) => s.code === code) ?? defaultFormat(code);
        return (
          <section className="ipos-card ipos-card-body" key={code}>
            <ActionForm action={saveFormat} label="Simpan perubahan">
              <div>
                <h2 className="ipos-section-title">{label}</h2>
                <p className="ipos-muted text-xs">Kode transaksi: {code}</p>
              </div>
              <div className="ipos-form-grid w-full">
                <input type="hidden" name="code" value={code} />
                <label className="ipos-field">
                  Pola nomor
                  <input name="pattern" defaultValue={f.pattern} aria-label={`Pola ${label}`} />
                </label>
                <label className="ipos-field">
                  Jumlah digit
                  <input name="digits" type="number" min={3} max={10} defaultValue={f.digits} />
                </label>
                <label className="ipos-field">
                  Reset nomor
                  <select name="resetPeriod" defaultValue={f.reset}>
                    <option value="MONTHLY">Bulanan</option>
                    <option value="YEARLY">Tahunan</option>
                    <option value="NEVER">Tidak diulang</option>
                  </select>
                </label>
              </div>
            </ActionForm>
          </section>
        );
      })}
      <p className="ipos-muted">
        Kode otomatis di bawah ini berlaku untuk semua cabang dan dipakai bila kode dikosongkan saat menambah data.
      </p>
      {AUTO_KINDS.map((k) => (
        <section className="ipos-card ipos-card-body" key={k}>
          <ActionForm action={saveMasterFormat} label="Simpan perubahan">
            <h2 className="ipos-section-title">Kode {AUTO_CODES[k].label.toLowerCase()}</h2>
            <div className="ipos-form-grid w-full">
              <input type="hidden" name="kind" value={k} />
              <label className="ipos-field">
                Pola kode
                <input name="pattern" defaultValue={auto[k].pattern} maxLength={20} />
              </label>
              <label className="ipos-field">
                Jumlah digit
                <input name="digits" type="number" min={1} max={9} defaultValue={auto[k].digits} />
              </label>
              <label className="ipos-field">
                Nomor terakhir
                <input name="lastNo" type="number" min={0} max={MAX_LAST_NO} defaultValue={auto[k].lastNo} />
              </label>
            </div>
          </ActionForm>
        </section>
      ))}
      <Link href="/nomor" className="ipos-btn w-fit">
        Kembali ke daftar
      </Link>
    </div>
  );
}
export default function Page() {
  return (
    <AppShell
      active="/nomor"
      title="Ubah Nomor Transaksi"
      description="Sesuaikan pola, digit, dan periode reset nomor transaksi."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi />
      </Suspense>
    </AppShell>
  );
}
