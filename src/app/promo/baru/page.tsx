import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { requirePermission } from "@/lib/auth";
import { PromoForm } from "../form";

async function Isi() {
  await requirePermission("promo.create");
  return <PromoForm editing={null} />;
}

export default function Page() {
  return (
    <AppShell active="/promo" title="Promo Baru" description="Atur periode, jam, hari, dan prioritas. Item ditambahkan setelah promo disimpan.">
      <Suspense fallback={<div className="ipos-card ipos-card-body">Memuat...</div>}>
        <Isi />
      </Suspense>
    </AppShell>
  );
}