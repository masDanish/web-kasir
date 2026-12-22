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
import { editable } from "../../../../pembelian/input";
import { purchaseAccountOptions } from "@/lib/purchase/account-options";
import { salesAccountsOf } from "@/lib/sales/sales";
import { SalesEditor } from "../../../editor";
import { salesEditorLines, shipLines } from "../../../editor-data";
import { saveFaktur } from "../../actions";

type Params = Promise<{ id: string }>;

async function Isi({ params }: { params: Params }) {
  const { user, branch } = await requirePermission("penjualan.update");
  const id = pageId((await params).id);
  if (id === null) notFound();
  const lines = { orderBy: { lineNo: "asc" } } as const;
  const d = await prisma.document.findFirst({
    where: { id, branchId: branch.id, type: "SALE" },
    include: {
      customer: { select: { id: true, name: true } },
      sales: {
        include: { salesperson: { select: { id: true, name: true, commissionSystem: true } } },
        orderBy: { position: "asc" },
      },
      lines,
      source: { include: { lines } },
    },
  });
  if (!d) notFound();
  if (d.status !== "DRAFT") redirect(`/penjualan/faktur/${id}`);
  const warehouses = await editorWarehouses(branch.id, d.warehouseId);
  const warehouseId = d.warehouseId ?? warehouses[0]?.id ?? 0;
  return (
    <SalesEditor
      id={d.id}
      invoice
      order={d.source && { id: d.source.id, number: d.source.number }}
      basePath="/penjualan/faktur"
      warehouses={warehouses}
      today={localDate(new Date(), branch.timezone)}
      save={saveFaktur}
      canPrice={can(user.role.permissions, "hargajual.update")}
      history={can(user.role.permissions, "penjualan.view")}
      buyHistory={can(user.role.permissions, "pembelian.view")}
      salesFromCustomer={(await readGeneral()).salesFromCustomer}
      canNewItem={can(user.role.permissions, "item.create")}
      accountOptions={await purchaseAccountOptions(branch.id)}
      initial={{
        customer: d.customer,
        sales: d.sales.map((s) => salesRow(s.salesperson, s.commission)),
        warehouseId,
        date: localDate(d.date, branch.timezone),
        dueDate: d.dueDate ? localDate(d.dueDate, branch.timezone) : "",
        note: d.note ?? "",
        ...editorTerms(d),
        storeCost: d.storeCost.isZero() ? "" : editable(d.storeCost.toFixed(2)),
        accounts: salesAccountsOf(d),
        lines: d.source
          ? await shipLines(warehouseId, d.source.lines, d.lines)
          : await salesEditorLines(warehouseId, d.lines),
      }}
    />
  );
}

export default function Page({ params }: { params: Params }) {
  return (
    <AppShell active="/penjualan/faktur" title="Ubah Draf Faktur">
      <Suspense fallback={<Skeleton />}>
        <Isi params={params} />
      </Suspense>
    </AppShell>
  );
}
