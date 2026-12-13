import { Suspense } from "react";
import { Skeleton } from "@/components/skeleton";
import { AppShell } from "@/components/app-shell";
import { requirePermission } from "@/lib/core/auth";
import { PromoForm } from "../form";

async function Isi() {
  await requirePermission("promo.create");
  return <PromoForm editing={null} />;
}

export default function Page() {
  return (
    <AppShell
      active="/promo"
      title="Promo Baru"
      description="Atur periode, jam, hari, dan prioritas. Item ditambahkan setelah promo disimpan."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi />
      </Suspense>
    </AppShell>
  );
}
