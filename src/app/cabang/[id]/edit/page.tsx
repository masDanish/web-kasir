import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { Isi } from "../../page";

async function Ubah({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Isi searchParams={Promise.resolve({ edit: id })} formOnly />;
}

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <AppShell active="/cabang" title="Ubah Cabang" description="Perbarui nama dan zona waktu cabang.">
      <Suspense fallback={<Skeleton />}>
        <Ubah params={params} />
      </Suspense>
    </AppShell>
  );
}
