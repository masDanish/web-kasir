import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { KINDS } from "../../../kinds";
import { DocEdit, type Params } from "../../../pages";

const kind = KINDS.TRANSFER;
export default function Page({ params }: { params: Params }) {
  return (
    <AppShell active={kind.path} title={`Ubah Draf ${kind.title}`}>
      <Suspense fallback={<Skeleton />}>
        <DocEdit type="TRANSFER" params={params} />
      </Suspense>
    </AppShell>
  );
}
