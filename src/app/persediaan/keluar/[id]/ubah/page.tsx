import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { KINDS } from "../../../kinds";
import { DocEdit, type Params } from "../../../pages";

const kind = KINDS.ITEM_OUT;
export default function Page({ params }: { params: Params }) {
  return (
    <AppShell active={kind.path} title={`Ubah Draf ${kind.title}`}>
      <Suspense fallback={<Skeleton />}>
        <DocEdit type="ITEM_OUT" params={params} />
      </Suspense>
    </AppShell>
  );
}
