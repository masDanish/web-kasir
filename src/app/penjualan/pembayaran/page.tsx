import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { SettlementList, type ListSP } from "../../keuangan/settlements";
import { SETTLE } from "../../keuangan/sides";

const t = SETTLE.piutang;
export default function Page({ searchParams }: { searchParams: ListSP }) {
  return (
    <AppShell active={t.path} title={t.title} description={t.description}>
      <Suspense fallback={<Skeleton />}>
        <SettlementList side="piutang" searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
