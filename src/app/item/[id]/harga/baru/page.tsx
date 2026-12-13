import { notFound } from "next/navigation";
import { Skeleton } from "@/components/skeleton";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { requirePermission } from "@/lib/core/auth";
import { loadItemPrices } from "@/lib/catalog/item-price";
import { PriceForm } from "../form";

async function Isi({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("item.update");
  const n = Number((await params).id);
  const item = Number.isInteger(n) && n > 0 ? await loadItemPrices(n) : null;
  if (!item) notFound();
  return <PriceForm item={item} editing={null} />;
}

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <AppShell active="/item" title="Tambah Harga" description="Harga jual baru untuk item ini.">
      <Suspense fallback={<Skeleton />}>
        <Isi params={params} />
      </Suspense>
    </AppShell>
  );
}
