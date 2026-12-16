import { Skeleton } from "@/components/skeleton";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { CopyFrom } from "../copy-from";
import { Isi } from "../page";
export default function Page() {
  return (
    <AppShell
      active="/perkiraan"
      title="Ubah Setting Perkiraan"
      description="Atur akun yang digunakan untuk setiap jenis transaksi."
    >
      <Suspense fallback={<Skeleton />}>
        <CopyFrom />
        <Isi formOnly />
      </Suspense>
    </AppShell>
  );
}
