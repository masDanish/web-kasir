import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { KINDS } from "../../kinds";
import { DocDetail, type Params } from "../../pages";

const kind = KINDS.ITEM_OUT;
export default function Page({ params }: { params: Params }) {
  return (
    <AppShell active={kind.path} title={`Rincian ${kind.title}`}>
      <Suspense fallback={<Skeleton />}>
        <DocDetail type="ITEM_OUT" params={params} />
      </Suspense>
    </AppShell>
  );
}
