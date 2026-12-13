import { Skeleton } from "@/components/skeleton";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Isi } from "../../page";

async function EditContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Isi formOnly userId={id} />;
}

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <AppShell active="/pengguna" title="Ubah Pengguna" description="Perbarui role, password, dan akses cabang.">
      <Suspense fallback={<Skeleton />}>
        <EditContent params={params} />
      </Suspense>
    </AppShell>
  );
}
