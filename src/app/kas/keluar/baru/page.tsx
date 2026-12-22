import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { CASH_PAGE } from "../../../keuangan/cash-kinds";
import { CashNew } from "../../../keuangan/cash-pages";

const k = CASH_PAGE.OUT;
export default function Page({ searchParams }: { searchParams: Promise<{ dari?: string | string[] }> }) {
  return (
    <AppShell active={k.path} title={k.add}>
      <Suspense fallback={<Skeleton />}>
        <CashNew type="OUT" searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
