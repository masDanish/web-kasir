import { Skeleton } from "@/components/skeleton";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Isi } from "../page";
export default function Page() {
  return (
    <AppShell active="/role" title="Tambah Role" description="Buat role baru dan atur hak aksesnya.">
      <Suspense fallback={<Skeleton />}>
        <Isi formOnly />
      </Suspense>
    </AppShell>
  );
}
