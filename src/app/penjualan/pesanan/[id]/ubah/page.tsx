import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { readGeneral } from "@/lib/core/app-settings";
import { can, requirePermission } from "@/lib/core/auth";
import { localDate } from "@/lib/core/dates";
import { salesRow } from "@/lib/pos/pos-catalog";
import { prisma } from "@/lib/core/prisma";
import { editorTerms, editorWarehouses, pageId } from "../../../../pembelian/editor-data";
import { SalesEditor } from "../../../editor";
import { salesEditorLines } from "../../../editor-data";
import { savePesanan } from "../../actions";

type Params = Promise<{ id: string }>;

async function Isi({ params }: { params: Params }) {
  const { user, branch } = await requirePermission("pesananjual.update");
  const id = pageId((await params).id);
  if (id === null) notFound();
  const d = await prisma.document.findFirst({
    where: { id, branchId: branch.id, type: "SALES_ORDER" },
    include: {
      customer: { select: { id: true, name: true } },
      sales: {
        include: { salesperson: { select: { id: true, name: true, commissionSystem: true } } },
        orderBy: { position: "asc" },
      },
      lines: { orderBy: { lineNo: "asc" } },
    },
  });
  if (!d) notFound();
  if (d.status !== "DRAFT") redirect(`/penjualan/pesanan/${id}`);
  const warehouses = await editorWarehouses(branch.id, d.warehouseId);
  const warehouseId = d.warehouseId ?? warehouses[0]?.id ?? 0;
  return (
    <SalesEditor
      id={d.id}
      basePath="/penjualan/pesanan"
      warehouses={warehouses}
      today={localDate(new Date(), branch.timezone)}
      save={savePesanan}
      canPrice={can(user.role.permissions, "hargajual.update")}
      history={can(user.role.permissions, "penjualan.view")}
      buyHistory={can(user.role.permissions, "pembelian.view")}
      salesFromCustomer={(await readGeneral()).salesFromCustomer}
      canNewItem={can(user.role.permissions, "item.create")}
      initial={{
        customer: d.customer,
        sales: d.sales.map((s) => salesRow(s.salesperson, s.commission)),
        warehouseId,
        date: localDate(d.date, branch.timezone),
        deliveryDate: d.deliveryDate ? localDate(d.deliveryDate, branch.timezone) : "",
        note: d.note ?? "",
        ...editorTerms(d),
        lines: await salesEditorLines(warehouseId, d.lines),
      }}
    />
  );
}

export default function Page({ params }: { params: Params }) {
  return (
    <AppShell active="/penjualan/pesanan" title="Ubah Draf Pesanan">
      <Suspense fallback={<Skeleton />}>
        <Isi params={params} />
      </Suspense>
    </AppShell>
  );
}
