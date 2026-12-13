import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { SettlementDetail, type Params } from "../../../keuangan/settlements";
import { SETTLE } from "../../../keuangan/sides";

const t = SETTLE.piutang;
export default function Page({ params }: { params: Params }) {
  return (
    <AppShell active={t.path} title={`Rincian ${t.title}`}>
      <Suspense fallback={<Skeleton />}>
        <SettlementDetail side="piutang" params={params} />
      </Suspense>
    </AppShell>
  );
}
