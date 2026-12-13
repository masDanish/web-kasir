import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { requirePermission } from "@/lib/core/auth";
import { DisplayForm } from "../form";

async function Isi() {
  await requirePermission("kasirset.create");
  return <DisplayForm />;
}

export default function Page() {
  return (
    <AppShell active="/kasir/pengaturan" title="Tambah Tipe Layar">
      <Suspense fallback={<Skeleton />}>
        <Isi />
      </Suspense>
    </AppShell>
  );
}
