import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { CASH_PAGE } from "../../../keuangan/cash-kinds";
import { CashDetail } from "../../../keuangan/cash-pages";
import type { Params } from "../../../keuangan/settlements";

const k = CASH_PAGE.TRANSFER;
export default function Page({ params }: { params: Params }) {
  return (
    <AppShell active={k.path} title={`Rincian ${k.title}`}>
      <Suspense fallback={<Skeleton />}>
        <CashDetail type="TRANSFER" params={params} />
      </Suspense>
    </AppShell>
  );
}
