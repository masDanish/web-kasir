import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { requirePermission } from "@/lib/auth";
import { QuickSearch } from "./quick-search";

async function Isi() {
  await requirePermission("item.view");
  return <QuickSearch />;
}

export default function Page() {
  return (
    <AppShell active="/item" title="Cari Item Cepat" description="Pencarian dengan kode, nama, atau barcode. Dasar untuk layar kasir.">
      <Suspense fallback={<div className="ipos-card ipos-card-body">Memuat...</div>}>
        <Isi />
      </Suspense>
    </AppShell>
  );
}