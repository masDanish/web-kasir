import { notFound } from "next/navigation";
import { Skeleton } from "@/components/skeleton";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { requirePermission } from "@/lib/core/auth";
import { loadItemDiscounts } from "@/lib/catalog/item-discount";
import { GroupDiscountForm } from "../form";

async function Isi({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("item.update");
  const n = Number((await params).id);
  const item = Number.isInteger(n) && n > 0 ? await loadItemDiscounts(n) : null;
  if (!item) notFound();
  return <GroupDiscountForm item={item} editing={null} />;
}

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <AppShell active="/item" title="Tambah Diskon Grup" description="Diskon khusus satu grup pelanggan untuk item ini.">
      <Suspense fallback={<Skeleton />}>
        <Isi params={params} />
      </Suspense>
    </AppShell>
  );
}
