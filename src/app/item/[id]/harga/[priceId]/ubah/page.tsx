import { notFound } from "next/navigation";
import { Skeleton } from "@/components/skeleton";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { requirePermission } from "@/lib/core/auth";
import { loadItemPrices } from "@/lib/catalog/item-price";
import { PriceForm } from "@/app/item/[id]/harga/form";

type P = Promise<{ id: string; priceId: string }>;

async function Isi({ params }: { params: P }) {
  await requirePermission("item.update");
  const p = await params;
  const n = Number(p.id);
  const priceId = Number(p.priceId);
  const item = Number.isInteger(n) && n > 0 ? await loadItemPrices(n) : null;
  if (!item) notFound();
  const unit = item.units.find((u) => u.prices.some((x) => x.id === priceId));
  const row = unit?.prices.find((x) => x.id === priceId);
  if (!unit || !row) notFound();
  return <PriceForm item={item} editing={{ row, unitRowId: unit.id }} />;
}

export default function Page({ params }: { params: P }) {
  return (
    <AppShell active="/item" title="Ubah Harga" description="Ubah harga jual item.">
      <Suspense fallback={<Skeleton />}>
        <Isi params={params} />
      </Suspense>
    </AppShell>
  );
}
