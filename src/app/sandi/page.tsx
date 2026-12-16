import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { Prisma } from "@/generated/prisma/client";
import { can, requirePermission } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";
import { encodeCost, readCostCode } from "@/lib/label/cost-code";
import { simpanSandi } from "./actions";

async function Isi() {
  const { user } = await requirePermission("sandi.view");
  const canEdit = can(user.role.permissions, "sandi.update");
  const code = await readCostCode(prisma);
  const fields = (
    <fieldset key={code} disabled={!canEdit} className="grid grid-cols-5 gap-3 sm:grid-cols-10">
      {Array.from({ length: 10 }, (_, i) => (
        <label key={i} className="ipos-field text-center">
          <span>{i}</span>
          <input
            name={`angka${i}`}
            defaultValue={code?.[i] ?? ""}
            maxLength={1}
            autoComplete="off"
            className="ipos-input text-center uppercase"
            aria-label={`Huruf untuk angka ${i}`}
          />
        </label>
      ))}
    </fieldset>
  );
  return (
    <section className="ipos-card max-w-3xl">
      <div className="ipos-card-title">Huruf pengganti angka</div>
      <div className="ipos-card-body flex flex-col gap-4">
        <p>
          Harga pokok bisa dicetak di label barang dalam bentuk huruf, jadi pegawai yang tahu sandinya bisa membaca
          modal barang. Nyalakan <b>Sandi harga pokok</b> di ukuran labelnya.
        </p>
        {canEdit ? (
          <ActionForm action={simpanSandi} label="Simpan sandi">
            {fields}
          </ActionForm>
        ) : (
          fields
        )}
        <p className="ipos-muted">
          {code
            ? `Contoh: harga pokok Rp12.500 ditulis ${encodeCost(code, new Prisma.Decimal(12500))}.`
            : "Sandi belum diatur, jadi harga pokok belum bisa dicetak di label."}
        </p>
      </div>
    </section>
  );
}

export default function Page() {
  return (
    <AppShell active="/sandi" title="Sandi Harga Pokok" description="Huruf pengganti angka untuk harga pokok di label.">
      <Suspense fallback={<Skeleton />}>
        <Isi />
      </Suspense>
    </AppShell>
  );
}
