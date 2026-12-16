import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { DebtNew, type NewSP } from "../../debts";

export default function Page({ searchParams }: { searchParams: NewSP }) {
  return (
    <AppShell
      active="/saldo-awal/hutang"
      title="Saldo Awal Hutang Baru"
      description="Catat satu faktur lama. Yang diisi hanya sisa yang belum dibayar."
    >
      <Suspense fallback={<Skeleton />}>
        <DebtNew side="hutang" searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
