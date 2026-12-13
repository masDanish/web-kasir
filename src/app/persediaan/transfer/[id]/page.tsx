import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { KINDS } from "../../kinds";
import { DocDetail, type Params } from "../../pages";
import { Incoming } from "../incoming";

const kind = KINDS.TRANSFER;
export default function Page({ params }: { params: Params }) {
  return (
    <AppShell active={kind.path} title={`Rincian ${kind.title}`}>
      <Suspense fallback={<Skeleton />}>
        <DocDetail
          type="TRANSFER"
          params={params}
          extra={(d) => d.incoming && <Incoming id={d.id} allowed={d.allow("terimatransfer.update")} />}
        />
      </Suspense>
    </AppShell>
  );
}
