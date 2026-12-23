import { notFound } from "next/navigation";
import { Skeleton } from "@/components/skeleton";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { requirePermission } from "@/lib/core/auth";
import { limitedBy } from "@/lib/core/limits";
import { loadItem } from "@/lib/catalog/item";
import { UnitForm } from "../form";

async function Isi({ params }: { params: Promise<{ id: string }> }) {
  const { user } = await requirePermission("item.update");
  const n = Number((await params).id);
  const item = Number.isInteger(n) && n > 0 ? await loadItem(n) : null;
  if (!item) notFound();
  return <UnitForm hideCost={limitedBy(user.role, "pokokitem")} item={item} editing={null} />;
}

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <AppShell active="/item" title="Tambah Satuan" description="Satuan konversi baru untuk item ini.">
      <Suspense fallback={<Skeleton />}>
        <Isi params={params} />
      </Suspense>
    </AppShell>
  );
}
