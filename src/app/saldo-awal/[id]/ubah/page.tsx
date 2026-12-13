import { notFound, redirect } from "next/navigation";
import { Skeleton } from "@/components/skeleton";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { requirePermission } from "@/lib/core/auth";
import { localDate } from "@/lib/core/dates";
import { prisma } from "@/lib/core/prisma";
import { HeaderForm } from "../../form";

async function Isi({ params }: { params: Promise<{ id: string }> }) {
  const { branch } = await requirePermission("saldoawal.update");
  const n = Number((await params).id);
  const doc =
    Number.isInteger(n) && n > 0
      ? await prisma.stockDocument.findFirst({ where: { id: n, type: "OPENING", branchId: branch.id } })
      : null;
  if (!doc) notFound();
  if (doc.status !== "DRAFT") redirect(`/saldo-awal/${doc.id}`);
  const warehouses = await prisma.warehouse.findMany({
    where: { branchId: branch.id, active: true },
    select: { id: true, code: true, name: true },
    orderBy: { code: "asc" },
  });
  return (
    <HeaderForm
      warehouses={warehouses}
      today={localDate(new Date(), branch.timezone)}
      editing={{
        id: doc.id,
        date: localDate(doc.date, branch.timezone),
        warehouseId: doc.toWarehouseId,
        note: doc.note,
      }}
    />
  );
}

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <AppShell active="/saldo-awal" title="Ubah Saldo Awal Item">
      <Suspense fallback={<Skeleton />}>
        <Isi params={params} />
      </Suspense>
    </AppShell>
  );
}
