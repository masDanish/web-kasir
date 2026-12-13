import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import type { SP } from "@/lib/core/paging";
import { KINDS } from "../kinds";
import { DocList } from "../pages";

const kind = KINDS.ITEM_OUT;
export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <AppShell active={kind.path} title={kind.title} description={kind.description}>
      <Suspense fallback={<Skeleton />}>
        <DocList type="ITEM_OUT" searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
