import { Suspense } from "react";
import { Skeleton } from "@/components/skeleton";
import { AppShell } from "@/components/app-shell";
import { requirePermission } from "@/lib/core/auth";
import { QuickSearch } from "./quick-search";

async function Isi() {
  await requirePermission("item.view");
  return <QuickSearch />;
}

export default function Page() {
  return (
    <AppShell
      active="/item/cari"
      title="Cari Item Cepat"
      description="Pencarian dengan kode, nama, atau barcode. Dasar untuk layar kasir."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi />
      </Suspense>
    </AppShell>
  );
}
