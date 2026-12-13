import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import type { SP } from "@/lib/core/paging";
import { OPNAME } from "../kinds";
import { DocList } from "../pages";

export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <AppShell active={OPNAME.path} title={OPNAME.title} description={OPNAME.description}>
      <Suspense fallback={<Skeleton />}>
        <DocList type="OPNAME" searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
