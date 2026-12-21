import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { requirePermission } from "@/lib/core/auth";
import { localDate } from "@/lib/core/dates";
import { prisma } from "@/lib/core/prisma";
import { purchaseAccountOptions } from "@/lib/purchase/account-options";
import { editorWarehouses, purchaseTax } from "../../editor-data";
import { FreeReturnForm } from "./form";

async function Isi() {
  const { branch } = await requirePermission("returbeli.create");
  const warehouses = await editorWarehouses(branch.id);
  const banks = await prisma.bank.findMany({
    where: { active: true, debitAccountId: { not: null } },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  return (
    <div className="flex flex-col gap-5">
      <Link href="/pembelian/retur/baru" className="ipos-back-link">
        <ArrowLeft size={15} /> Retur dari faktur
      </Link>
      {warehouses.length === 0 ? (
        <section className="ipos-card ipos-card-body">Cabang ini belum punya gudang aktif.</section>
      ) : (
        <FreeReturnForm
          warehouses={warehouses}
          banks={banks}
          accounts={await purchaseAccountOptions(branch.id)}
          tax={await purchaseTax()}
          today={localDate(new Date(), branch.timezone)}
        />
      )}
    </div>
  );
}

export default function Page() {
  return (
    <AppShell
      active="/pembelian/retur"
      title="Retur Pembelian Tanpa Faktur"
      description="Untuk barang yang faktur belinya tidak diketahui. Retur langsung diposting, tanpa draf."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi />
      </Suspense>
    </AppShell>
  );
}
