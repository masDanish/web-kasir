import { Skeleton } from "@/components/skeleton";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { AccountEditor, type AkunSP } from "../page";

export default function Page({ searchParams }: { searchParams: AkunSP }) {
  return (
    <AppShell active="/daftar-akun" title="Tambah Perkiraan" description="Kode Baru di Daftar Rekening Perkiraan.">
      <Suspense fallback={<Skeleton />}>
        <AccountEditor searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
