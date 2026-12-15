import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { KINDS } from "../../../kinds";
import type { Params } from "../../../pages";
import { DocPrintPage, type PrintSearch } from "../../../print";

export default function Page({ params, searchParams }: { params: Params; searchParams: PrintSearch }) {
  return (
    <AppShell active={KINDS.TRANSFER.path}>
      <Suspense fallback={<Skeleton />}>
        <DocPrintPage type="TRANSFER" params={params} searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
