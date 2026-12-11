import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { requirePermission } from "@/lib/auth";
import { loadAssembly } from "@/lib/item-assembly";
import { ComponentForm } from "../../form";

type P = Promise<{ id: string; componentId: string }>;

async function Isi({ params }: { params: P }) {
  await requirePermission("item.update");
  const p = await params;
  const n = Number(p.id);
  const item = Number.isInteger(n) && n > 0 ? await loadAssembly(n) : null;
  const editing = item?.components.find((c) => c.componentId === Number(p.componentId)) ?? null;
  if (!item || item.type !== "ASSEMBLY" || !editing) notFound();
  return <ComponentForm assembly={item} editing={editing} />;
}

export default function Page({ params }: { params: P }) {
  return (
    <AppShell active="/item" title="Ubah Komponen" description="Ubah jumlah komponen per 1 rakitan.">
      <Suspense fallback={<div className="ipos-card ipos-card-body">Memuat...</div>}>
        <Isi params={params} />
      </Suspense>
    </AppShell>
  );
}