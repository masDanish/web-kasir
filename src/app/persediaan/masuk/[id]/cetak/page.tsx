import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { KINDS } from "../../../kinds";
import type { Params } from "../../../pages";
import { DocPrintPage, type PrintSearch } from "../../../print";

export default function Page({ params, searchParams }: { params: Params; searchParams: PrintSearch }) {
  return (
    <AppShell active={KINDS.ITEM_IN.path}>
      <Suspense fallback={<Skeleton />}>
        <DocPrintPage type="ITEM_IN" params={params} searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
