import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { CASH_PAGE } from "../../keuangan/cash-kinds";
import { CashList } from "../../keuangan/cash-pages";
import type { ListSP } from "../../keuangan/settlements";

const k = CASH_PAGE.TRANSFER;
export default function Page({ searchParams }: { searchParams: ListSP }) {
  return (
    <AppShell active={k.path} title={k.title} description={k.description}>
      <Suspense fallback={<Skeleton />}>
        <CashList type="TRANSFER" searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
