import { notFound } from "next/navigation";
import { Skeleton } from "@/components/skeleton";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { requirePermission } from "@/lib/core/auth";
import { loadAssembly } from "@/lib/catalog/item-assembly";
import { ComponentForm } from "../form";

async function Isi({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("item.update");
  const n = Number((await params).id);
  const item = Number.isInteger(n) && n > 0 ? await loadAssembly(n) : null;
  if (!item || item.type !== "ASSEMBLY") notFound();
  return <ComponentForm assembly={item} editing={null} />;
}

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <AppShell active="/item" title="Tambah Komponen" description="Barang atau rakitan lain yang menyusun rakitan ini.">
      <Suspense fallback={<Skeleton />}>
        <Isi params={params} />
      </Suspense>
    </AppShell>
  );
}
