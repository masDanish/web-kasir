import { Suspense } from "react";
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { readGeneral } from "@/lib/core/app-settings";
import { can, requirePermission } from "@/lib/core/auth";
import { localDate } from "@/lib/core/dates";
import { salesTaxDefault } from "@/lib/sales/sales-tax";
import { editorWarehouses } from "../../../pembelian/editor-data";
import { SalesEditor } from "../../editor";
import { savePesanan } from "../actions";

async function Isi() {
  const { user, branch } = await requirePermission("pesananjual.create");
  const warehouses = await editorWarehouses(branch.id);
  if (warehouses.length === 0)
    return (
      <section className="ipos-card ipos-card-body">
        Cabang ini belum punya gudang aktif.{" "}
        <Link href="/gudang" className="ipos-link">
          Atur gudang
        </Link>
      </section>
    );
  const today = localDate(new Date(), branch.timezone);
  const tax = await salesTaxDefault(branch.id); // Pajak bawaan penjualan di Pengaturan Umum, masih bisa diubah
  return (
    <SalesEditor
      id={null}
      basePath="/penjualan/pesanan"
      warehouses={warehouses}
      today={today}
      save={savePesanan}
      canPrice={can(user.role.permissions, "hargajual.update")}
      history={can(user.role.permissions, "penjualan.view")}
      buyHistory={can(user.role.permissions, "pembelian.view")}
      salesFromCustomer={(await readGeneral()).salesFromCustomer}
      canNewItem={can(user.role.permissions, "item.create")}
      initial={{
        customer: null,
        sales: [],
        warehouseId: warehouses[0].id,
        date: today,
        deliveryDate: "",
        note: "",
        discount: "",
        otherCost: "",
        taxMode: tax.taxMode,
        taxRate: tax.taxRate,
        lines: [],
      }}
    />
  );
}

export default function Page() {
  return (
    <AppShell
      active="/penjualan/pesanan"
      title="Buat Pesanan Penjualan"
      description="Disimpan sebagai draf dulu. Draf bisa dicetak sebagai penawaran; harga terkunci setelah pesanan diposting."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi />
      </Suspense>
    </AppShell>
  );
}
