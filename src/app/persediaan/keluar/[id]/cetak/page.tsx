import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { KINDS } from "../../../kinds";
import type { Params } from "../../../pages";
import { DocPrintPage, type PrintSearch } from "../../../print";

export default function Page({ params, searchParams }: { params: Params; searchParams: PrintSearch }) {
  return (
    <AppShell active={KINDS.ITEM_OUT.path}>
      <Suspense fallback={<Skeleton />}>
        <DocPrintPage type="ITEM_OUT" params={params} searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
