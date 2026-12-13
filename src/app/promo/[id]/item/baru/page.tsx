import Link from "next/link";
import { Skeleton } from "@/components/skeleton";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { requirePermission } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";
import { submit } from "../actions";

async function Isi({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("promo.update");
  const n = Number((await params).id);
  const promo = Number.isInteger(n) && n > 0 ? await prisma.promo.findUnique({ where: { id: n } }) : null;
  if (!promo) notFound();
  const back = `/promo/${promo.id}/item`;

  return (
    <section className="ipos-card max-w-3xl">
      <div className="ipos-card-title">Tambah item ke promo {promo.name}</div>
      <div className="ipos-card-body">
        <ActionForm action={submit} label="Simpan item">
          <div className="flex flex-col gap-4">
            <input type="hidden" name="intent" value="save" />
            <input type="hidden" name="promoId" value={promo.id} />
            <div className="ipos-form-grid">
              <label className="ipos-field">
                Kode item atau barcode *
                <input name="itemCode" maxLength={40} autoComplete="off" />
              </label>
              <label className="ipos-field">
                Satuan (kosong = semua satuan)
                <input name="unitName" maxLength={60} autoComplete="off" placeholder="contoh Dus" />
              </label>
              <label className="ipos-field">
                Diskon bertingkat * (contoh 10+5, maks. 4 tingkat)
                <input name="discount" maxLength={40} autoComplete="off" />
              </label>
            </div>
          </div>
        </ActionForm>
        <Link href={back} className="ipos-link mt-3 inline-block">
          Batal, kembali ke daftar item promo
        </Link>
      </div>
    </section>
  );
}

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <AppShell
      active="/promo"
      title="Tambah Item Promo"
      description="Masukkan item dengan kode atau barcode. Barcode satuan otomatis menentukan satuan."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi params={params} />
      </Suspense>
    </AppShell>
  );
}
