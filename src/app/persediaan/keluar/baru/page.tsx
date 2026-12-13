import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { KINDS } from "../../kinds";
import { DocNew } from "../../pages";

const kind = KINDS.ITEM_OUT;
export default function Page() {
  return (
    <AppShell
      active={kind.path}
      title={`${kind.title} Baru`}
      description="Disimpan sebagai draf dulu. Stok berubah saat diposting."
    >
      <Suspense fallback={<Skeleton />}>
        <DocNew type="ITEM_OUT" />
      </Suspense>
    </AppShell>
  );
}
