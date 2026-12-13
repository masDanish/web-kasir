import { Suspense } from "react";
import { Skeleton } from "@/components/skeleton";
import { AppShell } from "@/components/app-shell";
import { requirePermission } from "@/lib/core/auth";
import { ItemForm } from "../form";

async function Isi() {
  await requirePermission("item.create");
  return <ItemForm editing={null} />;
}

export default function Page() {
  return (
    <AppShell active="/item" title="Item Baru" description="Tambah barang, jasa, atau non inventory.">
      <Suspense fallback={<Skeleton />}>
        <Isi />
      </Suspense>
    </AppShell>
  );
}
