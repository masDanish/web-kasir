import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Skeleton } from "@/components/skeleton";
import { AppShell } from "@/components/app-shell";
import { requirePermission } from "@/lib/core/auth";
import { limitedBy } from "@/lib/core/limits";
import { loadItem } from "@/lib/catalog/item";
import { ItemForm } from "../form";

type SP = Promise<{ dari?: string | string[] }>;

async function Isi({ searchParams }: { searchParams: SP }) {
  const { user } = await requirePermission("item.create");
  const hideCost = limitedBy(user.role, "pokokitem");
  // ?dari=<id item>: duplikasi item itu
  const from = Number((await searchParams).dari ?? 0);
  if (!from) return <ItemForm editing={null} hideCost={hideCost} />;
  const copy = Number.isInteger(from) && from > 0 ? await loadItem(from) : null;
  if (!copy) notFound();
  return <ItemForm editing={null} copy={copy} hideCost={hideCost} />;
}

export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <AppShell active="/item" title="Item Baru" description="Tambah barang, jasa, atau non inventory.">
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
