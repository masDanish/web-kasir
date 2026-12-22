import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { can, requirePermission } from "@/lib/core/auth";
import { localDate } from "@/lib/core/dates";
import { prisma } from "@/lib/core/prisma";
import { purchaseAccountOptions } from "@/lib/purchase/account-options";
import { salesTaxDefault } from "@/lib/sales/sales-tax";
import { editorWarehouses } from "../../../pembelian/editor-data";
import { FreeSalesReturnForm } from "./form";

async function Isi() {
  const { user, branch } = await requirePermission("returjual.create");
  const warehouses = await editorWarehouses(branch.id);
  const banks = await prisma.bank.findMany({
    where: { active: true, debitAccountId: { not: null } },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  const tax = await salesTaxDefault(branch.id); // Pajak bawaan penjualan di Pengaturan Umum, masih bisa diubah
  return (
    <div className="flex flex-col gap-5">
      <Link href="/penjualan/retur/baru" className="ipos-back-link">
        <ArrowLeft size={15} /> Retur dari faktur atau nota
      </Link>
      {warehouses.length === 0 ? (
        <section className="ipos-card ipos-card-body">Cabang ini belum punya gudang aktif.</section>
      ) : (
        <FreeSalesReturnForm
          warehouses={warehouses}
          banks={banks}
          today={localDate(new Date(), branch.timezone)}
          canPrice={can(user.role.permissions, "hargajual.update")}
          tax={{ mode: tax.taxMode, rate: tax.taxRate }}
          accounts={await purchaseAccountOptions(branch.id)}
        />
      )}
    </div>
  );
}

export default function Page() {
  return (
    <AppShell
      active="/penjualan/retur"
      title="Retur Penjualan Tanpa Faktur"
      description="Untuk barang yang faktur atau notanya tidak ada lagi. Komisi sales dan poin tidak ikut dikurangi."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi />
      </Suspense>
    </AppShell>
  );
}
