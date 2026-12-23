import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { can, requirePermission } from "@/lib/core/auth";
import { localDate } from "@/lib/core/dates";
import { limitedBy } from "@/lib/core/limits";
import { prisma } from "@/lib/core/prisma";
import { purchaseAccountOptions } from "@/lib/purchase/account-options";
import { PurchaseEditor } from "../../../editor";
import { editorAccounts, editorLines, editorTerms, editorWarehouses, pageId, receiveLines } from "../../../editor-data";
import { saveFaktur } from "../../actions";

type Params = Promise<{ id: string }>;

async function Isi({ params }: { params: Params }) {
  const { user, branch } = await requirePermission("pembelian.update");
  const id = pageId((await params).id);
  if (id === null) notFound();
  const lines = { orderBy: { lineNo: "asc" } } as const;
  const d = await prisma.document.findFirst({
    where: { id, branchId: branch.id, type: "PURCHASE" },
    include: { supplier: { select: { id: true, name: true } }, lines, source: { include: { lines } } },
  });
  if (!d) notFound();
  if (d.status !== "DRAFT") redirect(`/pembelian/faktur/${id}`);
  const warehouses = await editorWarehouses(branch.id, d.warehouseId);
  return (
    <PurchaseEditor
      id={d.id}
      order={d.source && { id: d.source.id, number: d.source.number }}
      basePath="/pembelian/faktur"
      warehouses={warehouses}
      today={localDate(new Date(), branch.timezone)}
      save={saveFaktur}
      history={can(user.role.permissions, "pembelian.view")}
      canPrice={can(user.role.permissions, "item.update")}
      canNewItem={can(user.role.permissions, "item.create")}
      accountOptions={await purchaseAccountOptions(branch.id, [
        d.otherCostFromId,
        d.otherCostAccountId,
        d.taxAccountId,
      ])}
      initial={{
        supplier: d.supplier,
        warehouseId: d.warehouseId ?? warehouses[0]?.id ?? 0,
        date: localDate(d.date, branch.timezone),
        dueDate: d.dueDate ? localDate(d.dueDate, branch.timezone) : "",
        note: d.note ?? "",
        ...editorTerms(d),
        accounts: editorAccounts(d),
        lines: d.source
          ? await receiveLines(branch.id, d.source.lines, d.lines, limitedBy(user.role, "pokokbeli"))
          : await editorLines(branch.id, d.lines, limitedBy(user.role, "pokokbeli")),
      }}
    />
  );
}

export default function Page({ params }: { params: Params }) {
  return (
    <AppShell active="/pembelian/faktur" title="Ubah Draf Faktur">
      <Suspense fallback={<Skeleton />}>
        <Isi params={params} />
      </Suspense>
    </AppShell>
  );
}
