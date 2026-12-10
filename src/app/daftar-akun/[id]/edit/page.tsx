import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Isi } from "../../page";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <AppShell active="/daftar-akun" title="Ubah Daftar Akun Perkiraan" description="Perbarui informasi data yang dipilih.">
    <Suspense fallback={<div className="ipos-card ipos-card-body">Memuat formulir...</div>}>
      <Isi searchParams={Promise.resolve({ edit: id })} formOnly />
    </Suspense>
  </AppShell>;
}
