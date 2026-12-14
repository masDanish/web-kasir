import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { ImportContent } from "./content";

export default function Page() {
  return (
    <AppShell
      active="/import"
      title="Import Excel"
      description="Masukkan item, supplier, atau pelanggan dari berkas .xlsx. Stok awal tetap lewat Saldo Awal Item."
    >
      <Suspense fallback={<Skeleton />}>
        <ImportContent source="EXCEL" />
      </Suspense>
    </AppShell>
  );
}
