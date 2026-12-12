import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { requirePermission } from "@/lib/auth";
import { localDate } from "@/lib/opening";
import { prisma } from "@/lib/prisma";
import { HeaderForm } from "../form";

async function Isi() {
  const { branch } = await requirePermission("saldoawal.create");
  const warehouses = await prisma.warehouse.findMany({
    where: { branchId: branch.id, active: true },
    select: { id: true, code: true, name: true },
    orderBy: { code: "asc" },
  });
  return <HeaderForm warehouses={warehouses} today={localDate(new Date(), branch.timezone)} editing={null} />;
}

export default function Page() {
  return (
    <AppShell active="/saldo-awal" title="Saldo Awal Item Baru" description="Isi tanggal dan gudang, baris barang diisi setelah disimpan.">
      <Suspense fallback={<div className="ipos-card ipos-card-body">Memuat...</div>}>
        <Isi />
      </Suspense>
    </AppShell>
  );
}