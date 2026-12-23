import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { requirePermission } from "@/lib/core/auth";
import { AUTO_CODES, AUTO_KINDS, MAX_LAST_NO, readAutoFormats } from "@/lib/core/auto-code";
import { NUMBER_PIECES } from "@/lib/core/number-pattern";
import { defaultFormat, lastNumbers, sampleNumber, TYPES } from "@/lib/core/numbering";
import { prisma } from "@/lib/core/prisma";
import { resetLastNo, saveFormat, saveMasterFormat } from "../actions";
import { NumberFields } from "./fields";

type SP = Promise<{ jenis?: string | string[] }>;

async function Isi({ searchParams }: { searchParams: SP }) {
  const { branch } = await requirePermission("nomor.update");
  const { jenis = TYPES[0][0] } = await searchParams;
  const kind = AUTO_KINDS.find((k) => k === jenis);
  const type = TYPES.find(([code]) => code === jenis);
  if (!kind && !type) notFound();
  if (kind) {
    const f = (await readAutoFormats(prisma))[kind];
    return (
      <section className="ipos-card max-w-3xl">
        <div className="ipos-card-title">Kode {AUTO_CODES[kind].label.toLowerCase()} otomatis</div>
        <div className="ipos-card-body">
          <ActionForm action={saveMasterFormat} label="Simpan" successHref="/nomor" cancelHref="/nomor">
            <p className="ipos-muted">Berlaku untuk semua cabang, dipakai bila kode dikosongkan saat menambah data.</p>
            <div className="ipos-form-grid w-full">
              <input type="hidden" name="kind" value={kind} />
              <label className="ipos-field">
                Pola kode
                <input name="pattern" defaultValue={f.pattern} maxLength={20} />
              </label>
              <label className="ipos-field">
                Digit
                <input name="digits" type="number" min={1} max={9} defaultValue={f.digits} />
              </label>
              <label className="ipos-field">
                No Terakhir
                <input name="lastNo" type="number" min={0} max={MAX_LAST_NO} defaultValue={f.lastNo} />
              </label>
            </div>
          </ActionForm>
        </div>
      </section>
    );
  }
  const [code, label] = type!;
  const saved = await prisma.numberFormat.findUnique({ where: { branchId_code: { branchId: branch.id, code } } });
  const { pattern, digits, reset } = saved ?? defaultFormat(code);
  const lastNo = (await lastNumbers(prisma, branch, [{ code, reset }])).get(code)!;
  const values = Object.fromEntries(
    NUMBER_PIECES.filter((p) => p.token !== "[CNT]").map(({ token }) => [
      token,
      sampleNumber({ pattern: token, digits: 1, reset }, branch, 0),
    ]),
  );
  return (
    <div className="flex flex-col gap-4">
      <nav className="flex flex-wrap gap-2" aria-label="Jenis transaksi">
        {TYPES.map(([c, l]) => (
          <Link
            key={c}
            href={`/nomor/edit?jenis=${c}`}
            className={c === code ? "ipos-btn ipos-btn-primary" : "ipos-btn"}
            aria-current={c === code ? "page" : undefined}
          >
            {l}
          </Link>
        ))}
      </nav>
      <section className="ipos-card">
        <div className="ipos-card-title">
          {label}, {branch.name}
        </div>
        <div className="ipos-card-body">
          <ActionForm action={saveFormat} label="Simpan" successHref="/nomor" cancelHref="/nomor" cancelLabel="Tutup">
            <div key={`${code}|${pattern}|${digits}|${reset}|${lastNo}`} className="ipos-form-grid w-full">
              <input type="hidden" name="code" value={code} />
              <NumberFields format={{ pattern, digits, reset }} lastNo={lastNo} values={values} />
            </div>
          </ActionForm>
        </div>
      </section>
      <section className="ipos-card">
        <div className="ipos-card-title">Reset No Terakhir</div>
        <div className="ipos-card-body flex flex-col gap-3">
          <p className="ipos-muted">
            Hitungan {label.toLowerCase()} kembali ke 0 memakai format yang tersimpan. Ditolak bila nomornya sudah
            dipakai dokumen.
          </p>
          <ActionForm action={resetLastNo} label="Reset No Terakhir">
            <input type="hidden" name="code" value={code} />
          </ActionForm>
        </div>
      </section>
    </div>
  );
}
export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <AppShell
      active="/nomor"
      title="Ubah Nomor Transaksi"
      description="Tujuh potongan format, digit, dan nomor terakhir satu jenis transaksi."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
