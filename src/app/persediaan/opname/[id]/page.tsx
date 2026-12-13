import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { OPNAME } from "../../kinds";
import type { Params } from "../../pages";
import { OpnameDetail } from "../detail";

export default function Page({ params }: { params: Params }) {
  return (
    <AppShell active={OPNAME.path} title="Rincian Stok Opname">
      <Suspense fallback={<Skeleton />}>
        <OpnameDetail params={params} />
      </Suspense>
    </AppShell>
  );
}
