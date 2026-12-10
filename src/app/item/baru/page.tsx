import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { requirePermission } from "@/lib/auth";
import { ItemForm } from "../form";

async function Isi() {
  await requirePermission("item.create");
  return <ItemForm editing={null} />;
}

export default function Page() {
  return (
    <AppShell active="/item" title="Item Baru" description="Tambah barang, jasa, atau non inventory.">
      <Suspense fallback={<div className="ipos-card ipos-card-body">Memuat...</div>}>
        <Isi />
      </Suspense>
    </AppShell>
  );
}