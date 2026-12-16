import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { GiroList, type GiroSP } from "../../keuangan/giro";

export default function Page({ searchParams }: { searchParams: GiroSP }) {
  return (
    <AppShell
      active="/pembelian/giro"
      title="Status BG/Cek Hutang"
      description="BG dan cek pembayaran hutang, dan tanda cairnya."
    >
      <Suspense fallback={<Skeleton />}>
        <GiroList side="hutang" searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
