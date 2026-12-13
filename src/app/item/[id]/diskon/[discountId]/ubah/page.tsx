import { notFound } from "next/navigation";
import { Skeleton } from "@/components/skeleton";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { requirePermission } from "@/lib/core/auth";
import { loadItemDiscounts } from "@/lib/catalog/item-discount";
import { GroupDiscountForm } from "../../form";

type P = Promise<{ id: string; discountId: string }>;

async function Isi({ params }: { params: P }) {
  await requirePermission("item.update");
  const p = await params;
  const n = Number(p.id);
  const item = Number.isInteger(n) && n > 0 ? await loadItemDiscounts(n) : null;
  const editing = item?.groupDiscounts.find((d) => d.id === Number(p.discountId)) ?? null;
  if (!item || !editing) notFound();
  return <GroupDiscountForm item={item} editing={editing} />;
}

export default function Page({ params }: { params: P }) {
  return (
    <AppShell active="/item" title="Ubah Diskon Grup" description="Ubah diskon grup pelanggan untuk item ini.">
      <Suspense fallback={<Skeleton />}>
        <Isi params={params} />
      </Suspense>
    </AppShell>
  );
}
