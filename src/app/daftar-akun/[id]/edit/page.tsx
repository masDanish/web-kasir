import { Skeleton } from "@/components/skeleton";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { AccountEditor } from "../../page";

async function EditContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <AccountEditor searchParams={Promise.resolve({ edit: id })} />;
}

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <AppShell active="/daftar-akun" title="Edit Perkiraan" description="Kode perkiraan tidak bisa diubah.">
      <Suspense fallback={<Skeleton />}>
        <EditContent params={params} />
      </Suspense>
    </AppShell>
  );
}
