import { Skeleton } from "@/components/skeleton";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Isi } from "../page";

export default function Page() {
  return (
    <AppShell
      active="/daftar-akun"
      title="Tambah Daftar Akun Perkiraan"
      description="Lengkapi informasi berikut untuk menambahkan data baru."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={Promise.resolve({})} formOnly />
      </Suspense>
    </AppShell>
  );
}
