import { notFound } from "next/navigation";
import { Skeleton } from "@/components/skeleton";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { requirePermission } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";
import { PromoForm } from "../../form";

async function Isi({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("promo.update");
  const n = Number((await params).id);
  const promo = Number.isInteger(n) && n > 0 ? await prisma.promo.findUnique({ where: { id: n } }) : null;
  if (!promo) notFound();
  return <PromoForm editing={promo} />;
}

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <AppShell active="/promo" title="Ubah Promo" description="Ubah periode, jam, hari, atau prioritas promo.">
      <Suspense fallback={<Skeleton />}>
        <Isi params={params} />
      </Suspense>
    </AppShell>
  );
}
