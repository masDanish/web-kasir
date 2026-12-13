import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { OPNAME } from "../../kinds";
import { OpnameNew } from "../detail";

export default function Page() {
  return (
    <AppShell
      active={OPNAME.path}
      title="Stok Opname Baru"
      description="Satu lembar untuk satu gudang, maksimal 500 barang. Stok berubah saat diposting."
    >
      <Suspense fallback={<Skeleton />}>
        <OpnameNew />
      </Suspense>
    </AppShell>
  );
}
