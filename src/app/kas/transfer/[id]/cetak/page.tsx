import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { CASH_PAGE } from "../../../../keuangan/cash-kinds";
import { CashPrint, type PrintParams, type PrintSearch } from "../../../../keuangan/print";

export default function Page({ params, searchParams }: { params: PrintParams; searchParams: PrintSearch }) {
  return (
    <AppShell active={CASH_PAGE.TRANSFER.path}>
      <Suspense fallback={<Skeleton />}>
        <CashPrint type="TRANSFER" params={params} searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
