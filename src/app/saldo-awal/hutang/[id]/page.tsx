import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import type { Params } from "../../../keuangan/settlements";
import { DebtDetail } from "../../debts";

export default function Page({ params }: { params: Params }) {
  return (
    <AppShell active="/saldo-awal/hutang" title="Rincian Saldo Awal Hutang">
      <Suspense fallback={<Skeleton />}>
        <DebtDetail side="hutang" params={params} />
      </Suspense>
    </AppShell>
  );
}
