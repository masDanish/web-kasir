import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { SettlementPrint, type PrintParams, type PrintSearch } from "../../../../keuangan/print";
import { SETTLE } from "../../../../keuangan/sides";

export default function Page({ params, searchParams }: { params: PrintParams; searchParams: PrintSearch }) {
  return (
    <AppShell active={SETTLE.hutang.path}>
      <Suspense fallback={<Skeleton />}>
        <SettlementPrint side="hutang" params={params} searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
