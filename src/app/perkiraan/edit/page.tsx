import { Skeleton } from "@/components/skeleton";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { SettingEditor, type SettingSP } from "../page";

export default function Page({ searchParams }: { searchParams: SettingSP }) {
  return (
    <AppShell
      active="/perkiraan"
      title="Ubah Setting Perkiraan"
      description="Isi kode perkiraan detail untuk tiap pengaturan. Hanya tab yang sedang dibuka yang disimpan."
    >
      <Suspense fallback={<Skeleton />}>
        <SettingEditor searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
