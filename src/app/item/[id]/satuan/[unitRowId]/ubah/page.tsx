import { notFound } from "next/navigation";
import { Skeleton } from "@/components/skeleton";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { requirePermission } from "@/lib/core/auth";
import { limitedBy } from "@/lib/core/limits";
import { loadItem } from "@/lib/catalog/item";
import { UnitForm } from "@/app/item/[id]/satuan/form";

type P = Promise<{ id: string; unitRowId: string }>;

async function Isi({ params }: { params: P }) {
  const { user } = await requirePermission("item.update");
  const p = await params;
  const n = Number(p.id);
  const rowId = Number(p.unitRowId);
  const item = Number.isInteger(n) && n > 0 ? await loadItem(n) : null;
  const editing = item?.units.find((u) => u.id === rowId) ?? null;
  if (!item || !editing) notFound();
  return <UnitForm hideCost={limitedBy(user.role, "pokokitem")} item={item} editing={editing} />;
}

export default function Page({ params }: { params: P }) {
  return (
    <AppShell active="/item" title="Ubah Satuan" description="Ubah barcode, harga pokok, atau konversi satuan.">
      <Suspense fallback={<Skeleton />}>
        <Isi params={params} />
      </Suspense>
    </AppShell>
  );
}
