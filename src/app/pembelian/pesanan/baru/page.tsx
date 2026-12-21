import { Suspense } from "react";
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { can, requirePermission } from "@/lib/core/auth";
import { localDate } from "@/lib/core/dates";
import { prisma } from "@/lib/core/prisma";
import { PurchaseEditor } from "../../editor";
import { purchaseTax } from "../../editor-data";
import { savePesanan } from "../actions";

async function Isi() {
  const { user, branch } = await requirePermission("pesananbeli.create");
  const warehouses = await prisma.warehouse.findMany({
    where: { branchId: branch.id, active: true },
    select: { id: true, name: true },
    orderBy: { id: "asc" },
  });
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
  return (
    <PurchaseEditor
      id={null}
      basePath="/pembelian/pesanan"
      warehouses={warehouses}
      today={today}
      save={savePesanan}
      history={can(user.role.permissions, "pembelian.view")}
      canNewItem={can(user.role.permissions, "item.create")}
      initial={{
        supplier: null,
        warehouseId: warehouses[0].id,
        date: today,
        deliveryDate: "",
        note: "",
        discount: "",
        otherCost: "",
        ...(await purchaseTax()),
        lines: [],
      }}
    />
  );
}

export default function Page() {
  return (
    <AppShell
      active="/pembelian/pesanan"
      title="Buat Pesanan Pembelian"
      description="Disimpan sebagai draf dulu. Setelah diposting, pesanan tidak bisa diubah."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi />
      </Suspense>
    </AppShell>
  );
}
