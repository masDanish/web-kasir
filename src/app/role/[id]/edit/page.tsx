import { Skeleton } from "@/components/skeleton";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Isi } from "../../page";

async function EditContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Isi formOnly roleId={id} />;
}

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <AppShell active="/role" title="Ubah Role" description="Atur nama dan hak akses role.">
      <Suspense fallback={<Skeleton />}>
        <EditContent params={params} />
      </Suspense>
    </AppShell>
  );
}
