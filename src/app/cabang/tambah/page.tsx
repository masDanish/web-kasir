import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { Isi } from "../page";

export default function Page() {
  return (
    <AppShell active="/cabang" title="Tambah Cabang" description="Cabang baru beserta gudang pertamanya.">
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={Promise.resolve({})} formOnly />
      </Suspense>
    </AppShell>
  );
}
