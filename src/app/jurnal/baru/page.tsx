import Link from "next/link";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { requirePermission } from "@/lib/auth";
import { localDate } from "@/lib/opening";
import { prisma } from "@/lib/prisma";
import { MAX_ROWS } from "@/lib/journal-view";
import { submit } from "../actions";

type Raw = string | string[] | undefined;
type SP = Promise<{ baris?: Raw }>;

async function Isi({ searchParams }: { searchParams: SP }) {
  const { branch } = await requirePermission("jurnal.create");
  const raw = Number((await searchParams).baris);
  const rows = Number.isInteger(raw) ? Math.min(Math.max(raw, 6), MAX_ROWS) : 8;
  const accounts = await prisma.account.findMany({
    where: { active: true, isGroup: false }, select: { code: true, name: true }, orderBy: { code: "asc" },
  });

  return (
    <section className="ipos-card max-w-4xl">
      <div className="ipos-card-title">Jurnal manual</div>
      <div className="ipos-card-body">
        <datalist id="daftar-akun">
          {accounts.map((a) => <option key={a.code} value={a.code}>{a.name}</option>)}
        </datalist>
        <ActionForm action={submit} label="Simpan jurnal">
          <div className="flex flex-col gap-4">
            <input type="hidden" name="intent" value="create" />
            <div className="ipos-form-grid">
              <label className="ipos-field">Tanggal *
                <input name="date" type="date" defaultValue={localDate(new Date(), branch.timezone)} required />
              </label>
              <label className="ipos-field">Keterangan
                <input name="note" maxLength={200} />
              </label>
            </div>
            <table className="ipos-table">
              <thead><tr><th>No</th><th>Kode akun</th><th>Debit (Rp)</th><th>Kredit (Rp)</th></tr></thead>
              <tbody>
                {Array.from({ length: rows }, (_, i) => (
                  <tr key={i}>
                    <td>{i + 1}</td>
                    <td><input name={`acc_${i}`} list="daftar-akun" autoComplete="off" maxLength={40} aria-label={`Akun baris ${i + 1}`} /></td>
                    <td><input name={`debit_${i}`} type="number" step="0.01" min={0} aria-label={`Debit baris ${i + 1}`} /></td>
                    <td><input name={`credit_${i}`} type="number" step="0.01" min={0} aria-label={`Kredit baris ${i + 1}`} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p>Total debit harus sama dengan total kredit. Akun yang sama di beberapa baris digabung.</p>
          </div>
        </ActionForm>
        <div className="mt-3 flex gap-4">
          {rows < MAX_ROWS && <Link href={`/jurnal/baru?baris=${Math.min(rows + 6, MAX_ROWS)}`} className="underline">Tambah baris (isian di atas akan hilang)</Link>}
          <Link href="/jurnal" className="underline">Batal</Link>
        </div>
      </div>
    </section>
  );
}

export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <AppShell active="/jurnal" title="Jurnal Manual Baru" description="Jurnal umum untuk transaksi di luar modul lain.">
      <Suspense fallback={<div className="ipos-card ipos-card-body">Memuat...</div>}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}