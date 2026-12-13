import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import type { ListSP } from "../../keuangan/settlements";
import { DebtList } from "../debts";

export default function Page({ searchParams }: { searchParams: ListSP }) {
  return (
    <AppShell
      active="/saldo-awal/piutang"
      title="Saldo Awal Piutang"
      description="Faktur pelanggan dari sebelum memakai aplikasi ini yang belum lunas."
    >
      <Suspense fallback={<Skeleton />}>
        <DebtList side="piutang" searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
