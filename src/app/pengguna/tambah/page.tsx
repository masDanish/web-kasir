import { Skeleton } from "@/components/skeleton";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Isi } from "../page";
export default function Page() {
  return (
    <AppShell active="/pengguna" title="Tambah Pengguna" description="Buat akun dan tentukan akses cabangnya.">
      <Suspense fallback={<Skeleton />}>
        <Isi formOnly />
      </Suspense>
    </AppShell>
  );
}
