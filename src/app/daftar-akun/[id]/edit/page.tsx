import { Skeleton } from "@/components/skeleton";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Isi } from "../../page";

async function EditContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <>
      <Isi searchParams={Promise.resolve({ edit: id })} formOnly />
    </>
  );
}

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <AppShell
      active="/daftar-akun"
      title="Ubah Daftar Akun Perkiraan"
      description="Perbarui informasi data yang dipilih."
    >
      {/* Dynamic route content is streamed inside Suspense. */}
      <Suspense fallback={<Skeleton />}>
        <EditContent params={params} />
      </Suspense>
    </AppShell>
  );
}
