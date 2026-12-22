import { Suspense } from "react";
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { can, requirePermission } from "@/lib/core/auth";
import { localDate } from "@/lib/core/dates";
import { readPosSettings } from "@/lib/pos/pos-settings";
import { prisma } from "@/lib/core/prisma";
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
  const tax = await readPosSettings(prisma, branch.id); // usulan awal sama dengan pajak kasir cabang ini, masih bisa diubah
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
        taxRate: tax.taxMode === "NONE" ? "" : tax.taxRate,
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
