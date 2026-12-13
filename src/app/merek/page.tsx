import { Skeleton } from "@/components/skeleton";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { SimpleMaster } from "@/components/simple-master";
import type { SP } from "@/lib/core/paging";
import { submit } from "./actions";

export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <AppShell active="/merek" title="Merek" description="Merek item.">
      <Suspense fallback={<Skeleton />}>
        <SimpleMaster model="brand" action={submit} searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
