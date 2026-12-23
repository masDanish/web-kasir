import { notFound } from "next/navigation";
import { Skeleton } from "@/components/skeleton";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { requirePermission } from "@/lib/core/auth";
import { limitedBy } from "@/lib/core/limits";
import { loadItem } from "@/lib/catalog/item";
import { ItemForm } from "../../form";

async function Isi({ params }: { params: Promise<{ id: string }> }) {
  const { user } = await requirePermission("item.update");
  const n = Number((await params).id);
  const editing = Number.isInteger(n) && n > 0 ? await loadItem(n) : null;
  if (!editing) notFound();
  return <ItemForm editing={editing} hideCost={limitedBy(user.role, "pokokitem")} />;
}

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <AppShell
      active="/item"
      title="Ubah Item"
      description="Ubah data item. Kode dan satuan dasar tidak diubah di sini."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi params={params} />
      </Suspense>
    </AppShell>
  );
}
