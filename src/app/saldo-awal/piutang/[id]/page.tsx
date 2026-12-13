import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import type { Params } from "../../../keuangan/settlements";
import { DebtDetail } from "../../debts";

export default function Page({ params }: { params: Params }) {
  return (
    <AppShell active="/saldo-awal/piutang" title="Rincian Saldo Awal Piutang">
      <Suspense fallback={<Skeleton />}>
        <DebtDetail side="piutang" params={params} />
      </Suspense>
    </AppShell>
  );
}
