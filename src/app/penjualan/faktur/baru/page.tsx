import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { readGeneral } from "@/lib/core/app-settings";
import { can, requirePermission } from "@/lib/core/auth";
import { localDate } from "@/lib/core/dates";
import { first } from "@/lib/core/paging";
import { salesTaxDefault } from "@/lib/sales/sales-tax";
import { salesRow } from "@/lib/pos/pos-catalog";
import { prisma } from "@/lib/core/prisma";
import { purchaseAccountOptions } from "@/lib/purchase/account-options";
import { NO_SALES_ACCOUNTS } from "@/lib/sales/sales";
import { orderState } from "@/lib/purchase/orders";
import { editorTerms, editorWarehouses, pageId } from "../../../pembelian/editor-data";
import { SalesEditor } from "../../editor";
import { shipLines } from "../../editor-data";
import { saveFaktur } from "../actions";

type SP = Promise<{ pesanan?: string | string[] }>;

async function Isi({ searchParams }: { searchParams: SP }) {
  const { user, branch } = await requirePermission("penjualan.create");
  const raw = first((await searchParams).pesanan);
  const orderId = raw ? pageId(raw) : null;
  if (raw && orderId === null) notFound();
  const order =
    orderId === null
      ? null
      : await prisma.document.findFirst({
          where: { id: orderId, branchId: branch.id, type: "SALES_ORDER" },
          include: {
            customer: { select: { id: true, name: true } },
            sales: {
              include: { salesperson: { select: { id: true, name: true, commissionSystem: true } } },
              orderBy: { position: "asc" },
            },
            lines: { orderBy: { lineNo: "asc" } },
          },
        });
  if (orderId !== null && !order) notFound();
  if (order && !["WAITING", "PARTIAL"].includes(orderState(order))) {
    return (
      <section className="ipos-card ipos-card-body">
        Pesanan {order.number} tidak sedang menunggu pengiriman.{" "}
        <Link href={`/penjualan/pesanan/${order.id}`} className="ipos-link">
          Lihat pesanan
        </Link>
      </section>
    );
  }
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
  const head = { date: today, dueDate: "", note: "" };
  const common = {
    id: null,
    invoice: true,
    basePath: "/penjualan/faktur",
    warehouses,
    today,
    save: saveFaktur,
    canPrice: can(user.role.permissions, "hargajual.update"),
    history: can(user.role.permissions, "penjualan.view"),
    buyHistory: can(user.role.permissions, "pembelian.view"),
    salesFromCustomer: (await readGeneral()).salesFromCustomer,
    canNewItem: can(user.role.permissions, "item.create"),
    accountOptions: await purchaseAccountOptions(branch.id),
  };
  if (!order) {
    const tax = await salesTaxDefault(branch.id); // Pajak bawaan penjualan di Pengaturan Umum, masih bisa diubah
    return (
      <SalesEditor
        {...common}
        initial={{
          ...head,
          customer: null,
          sales: [],
          warehouseId: warehouses[0].id,
          discount: "",
          otherCost: "",
          taxMode: tax.taxMode,
          taxRate: tax.taxRate,
          accounts: NO_SALES_ACCOUNTS,
          lines: [],
        }}
      />
    );
  }

  const terms = editorTerms(order);
  // biaya lain pesanan hanya diusulkan sekali, pada pengiriman pertama
  if (order.lines.some((l) => l.fulfilledQty.gt(0))) terms.otherCost = "";
  const warehouseId = warehouses.some((w) => w.id === order.warehouseId) ? order.warehouseId! : warehouses[0].id;
  return (
    <SalesEditor
      {...common}
      order={{ id: order.id, number: order.number }}
      initial={{
        ...head,
        ...terms,
        customer: order.customer,
        sales: order.sales.map((s) => salesRow(s.salesperson)),
        warehouseId,
        accounts: NO_SALES_ACCOUNTS,
        lines: await shipLines(warehouseId, order.lines, null),
      }}
    />
  );
}

export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <AppShell
      active="/penjualan/faktur"
      title="Faktur Penjualan Baru"
      description="Disimpan sebagai draf dulu. Stok dan piutang berubah saat diposting."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
