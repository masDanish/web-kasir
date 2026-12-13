import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { SettlementNew, type NewSP } from "../../../keuangan/settlements";
import { SETTLE } from "../../../keuangan/sides";

const t = SETTLE.piutang;
export default function Page({ searchParams }: { searchParams: NewSP }) {
  return (
    <AppShell active={t.path} title={`${t.title} Baru`}>
      <Suspense fallback={<Skeleton />}>
        <SettlementNew side="piutang" searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
