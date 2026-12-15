import Link from "next/link";
import { Skeleton } from "@/components/skeleton";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { requirePermission } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";
import { submit } from "../actions";
import { LineFields } from "../line-fields";

async function Isi({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("promo.update");
  const n = Number((await params).id);
  const promo = Number.isInteger(n) && n > 0 ? await prisma.promo.findUnique({ where: { id: n } }) : null;
  if (!promo) notFound();
  const back = `/promo/${promo.id}/item`;
  const active = { where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" as const } };
  const [categories, brands] = await Promise.all([prisma.category.findMany(active), prisma.brand.findMany(active)]);

  return (
    <section className="ipos-card max-w-3xl">
      <div className="ipos-card-title">Tambah baris promo {promo.name}</div>
      <div className="ipos-card-body">
        <ActionForm action={submit} label="Simpan">
          <div className="flex flex-col gap-4">
            <input type="hidden" name="intent" value="save" />
            <input type="hidden" name="promoId" value={promo.id} />
            <LineFields categories={categories} brands={brands} />
          </div>
        </ActionForm>
        <Link href={back} className="ipos-link mt-3 inline-block">
          Batal, kembali ke isi promo
        </Link>
      </div>
    </section>
  );
}

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <AppShell
      active="/promo"
      title="Tambah Baris Promo"
      description="Satu item, semua item satu jenis, atau semua item satu merek. Barcode satuan otomatis menentukan satuan."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi params={params} />
      </Suspense>
    </AppShell>
  );
}
