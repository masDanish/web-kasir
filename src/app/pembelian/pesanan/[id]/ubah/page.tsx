import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { can, requirePermission } from "@/lib/core/auth";
import { localDate } from "@/lib/core/dates";
import { limitedBy } from "@/lib/core/limits";
import { prisma } from "@/lib/core/prisma";
import { PurchaseEditor } from "../../../editor";
import { editorLines, editorTerms, editorWarehouses, pageId } from "../../../editor-data";
import { savePesanan } from "../../actions";

type Params = Promise<{ id: string }>;

async function Isi({ params }: { params: Params }) {
  const { user, branch } = await requirePermission("pesananbeli.update");
  const id = pageId((await params).id);
  if (id === null) notFound();
  const d = await prisma.document.findFirst({
    where: { id, branchId: branch.id, type: "PURCHASE_ORDER" },
    include: { supplier: { select: { id: true, name: true } }, lines: { orderBy: { lineNo: "asc" } } },
  });
  if (!d) notFound();
  if (d.status !== "DRAFT") redirect(`/pembelian/pesanan/${id}`);
  const warehouses = await editorWarehouses(branch.id, d.warehouseId);
  return (
    <PurchaseEditor
      id={d.id}
      basePath="/pembelian/pesanan"
      warehouses={warehouses}
      today={localDate(new Date(), branch.timezone)}
      save={savePesanan}
      history={can(user.role.permissions, "pembelian.view")}
      canNewItem={can(user.role.permissions, "item.create")}
      initial={{
        supplier: d.supplier,
        warehouseId: d.warehouseId ?? warehouses[0]?.id ?? 0,
        date: localDate(d.date, branch.timezone),
        deliveryDate: d.deliveryDate ? localDate(d.deliveryDate, branch.timezone) : "",
        note: d.note ?? "",
        ...editorTerms(d),
        lines: await editorLines(branch.id, d.lines, limitedBy(user.role, "pokokpesanan")),
      }}
    />
  );
}

export default function Page({ params }: { params: Params }) {
  return (
    <AppShell active="/pembelian/pesanan" title="Ubah Draf Pesanan">
      <Suspense fallback={<Skeleton />}>
        <Isi params={params} />
      </Suspense>
    </AppShell>
  );
}
