import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { GiroList, type GiroSP } from "../../keuangan/giro";

export default function Page({ searchParams }: { searchParams: GiroSP }) {
  return (
    <AppShell
      active="/penjualan/giro"
      title="Status BG/Cek Piutang"
      description="BG dan cek pembayaran piutang, dan tanda cairnya."
    >
      <Suspense fallback={<Skeleton />}>
        <GiroList side="piutang" searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
