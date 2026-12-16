import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { DebtNew, type NewSP } from "../../debts";

export default function Page({ searchParams }: { searchParams: NewSP }) {
  return (
    <AppShell
      active="/saldo-awal/piutang"
      title="Saldo Awal Piutang Baru"
      description="Catat satu faktur lama. Yang diisi hanya sisa yang belum dibayar."
    >
      <Suspense fallback={<Skeleton />}>
        <DebtNew side="piutang" searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
