import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { can, requirePermission } from "@/lib/core/auth";
import { first } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";
import { PRESETS } from "@/lib/label/label";
import { labelHit, toSize } from "@/lib/label/label-items";
import { pageId } from "../pembelian/editor-data";
import { PrintForm } from "./print-form";

type SP = Promise<{ item?: string | string[]; faktur?: string | string[] }>;

async function Isi({ searchParams }: { searchParams: SP }) {
  const { user, branch } = await requirePermission("label.view");
  const sp = await searchParams;
  const id = pageId(first(sp.item));
  const invoiceId = pageId(first(sp.faktur));
  const own = await prisma.labelTemplate.findMany({ where: { active: true }, orderBy: { name: "asc" } });
  const hit = id === null ? null : await labelHit(id);
  // dari faktur pembelian: semua barangnya, satu label untuk tiap satuan yang dibeli
  const lines =
    invoiceId !== null && can(user.role.permissions, "pembelian.view")
      ? await prisma.documentLine.findMany({
          where: { document: { id: invoiceId, branchId: branch.id, type: "PURCHASE", status: "POSTED" } },
          select: { itemId: true, itemUnitId: true, qty: true },
          orderBy: { lineNo: "asc" },
        })
      : [];
  const bought = (
    await Promise.all(
      lines.map(async (l) => {
        const h = await labelHit(l.itemId);
        return h?.units.some((u) => u.itemUnitId === l.itemUnitId)
          ? [{ hit: h, unitId: l.itemUnitId, qty: String(Math.min(Math.ceil(l.qty.toNumber()), 9999)) }]
          : [];
      }),
    )
  ).flat();
  return (
    <PrintForm
      key={`${id ?? 0}-${invoiceId ?? 0}`}
      initial={hit ? [{ hit, unitId: hit.defaultUnitId, qty: "1" }] : bought}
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
