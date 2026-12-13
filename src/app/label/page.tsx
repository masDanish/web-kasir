import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { requirePermission } from "@/lib/core/auth";
import { first } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";
import { PRESETS } from "@/lib/label/label";
import { labelHit, toSize } from "@/lib/label/label-items";
import { pageId } from "../pembelian/editor-data";
import { PrintForm } from "./print-form";

type SP = Promise<{ item?: string | string[] }>;

async function Isi({ searchParams }: { searchParams: SP }) {
  await requirePermission("label.view");
  const id = pageId(first((await searchParams).item));
  const own = await prisma.labelTemplate.findMany({ where: { active: true }, orderBy: { name: "asc" } });
  const hit = id === null ? null : await labelHit(id);
  return (
    <PrintForm
      key={id ?? 0}
      initial={hit ? [hit] : []}
      sizes={[
        ...own.map((t) => ({ key: `u${t.id}`, size: toSize(t) })),
        ...PRESETS.map((size, i) => ({ key: `c${i}`, size })),
      ]}
    />
  );
}

export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <AppShell
      active="/label"
      title="Cetak Barcode"
      description="Cetak label barcode barang di printer label, inkjet, atau laser."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
