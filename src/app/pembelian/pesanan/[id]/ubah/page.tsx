import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { requirePermission } from "@/lib/auth";
import { localDate } from "@/lib/opening";
import { prisma } from "@/lib/prisma";
import { purchaseItems } from "@/lib/purchase-catalog";
import { PurchaseEditor } from "../../../editor";
import { editable } from "../../../input";
import { savePesanan } from "../../actions";

type Params = Promise<{ id: string }>;

async function Isi({ params }: { params: Params }) {
  const { branch } = await requirePermission("pesananbeli.update");
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) notFound();
  const d = await prisma.document.findFirst({ where: { id, branchId: branch.id, type: "PURCHASE_ORDER" }, include: { supplier: { select: { id: true, name: true } }, lines: { orderBy: { lineNo: "asc" } } } });
  if (!d) notFound();
  if (d.status !== "DRAFT") redirect(`/pembelian/pesanan/${id}`);
  // gudang yang sudah nonaktif tetap terlihat; server menolaknya saat disimpan
  const warehouses = await prisma.warehouse.findMany({ where: { branchId: branch.id, OR: [{ active: true }, { id: d.warehouseId ?? 0 }] }, select: { id: true, name: true }, orderBy: { id: "asc" } });
  const items = new Map((await purchaseItems(prisma, [...new Set(d.lines.map((l) => l.itemId))])).map((i) => [i.itemId, i]));
  return (
    <PurchaseEditor id={d.id} basePath="/pembelian/pesanan" warehouses={warehouses} today={localDate(new Date(), branch.timezone)} save={savePesanan}
      initial={{
        supplier: d.supplier, warehouseId: d.warehouseId ?? warehouses[0]?.id ?? 0, date: localDate(d.date, branch.timezone), note: d.note ?? "",
        discount: d.discount ?? "", otherCost: d.otherCost.isZero() ? "" : editable(d.otherCost.toFixed(2)), taxMode: d.taxMode, taxRate: d.taxMode === "NONE" ? "" : d.taxRate.toString(),
        lines: d.lines.map((l) => {
          const item = items.get(l.itemId)!;
          return { itemId: l.itemId, code: item.code, name: item.name, units: item.units, itemUnitId: l.itemUnitId, qty: l.qty.toString().replace(".", ","), price: editable(l.price.toFixed(2)), discount: l.discount ?? "", sourceLineId: null };
        }),
      }} />
  );
}

export default function Page({ params }: { params: Params }) {
  return (
    <AppShell active="/pembelian/pesanan" title="Ubah Draf Pesanan">
      <Suspense fallback={<Skeleton />}><Isi params={params} /></Suspense>
    </AppShell>
  );
}
