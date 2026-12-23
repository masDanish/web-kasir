import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { can, requirePermission } from "@/lib/core/auth";
import { localDate } from "@/lib/core/dates";
import { limitedBy } from "@/lib/core/limits";
import { first } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";
import { purchaseAccountOptions } from "@/lib/purchase/account-options";
import { orderState } from "@/lib/purchase/purchase-order";
import { PurchaseEditor } from "../../editor";
import { editorTerms, editorWarehouses, pageId, purchaseTax, receiveLines } from "../../editor-data";
import { saveFaktur } from "../actions";

type SP = Promise<{ pesanan?: string | string[] }>;

async function Isi({ searchParams }: { searchParams: SP }) {
  const { user, branch } = await requirePermission("pembelian.create");
  const raw = first((await searchParams).pesanan);
  const orderId = raw ? pageId(raw) : null;
  if (raw && orderId === null) notFound();
  const order =
    orderId === null
      ? null
      : await prisma.document.findFirst({
          where: { id: orderId, branchId: branch.id, type: "PURCHASE_ORDER" },
          include: { supplier: { select: { id: true, name: true } }, lines: { orderBy: { lineNo: "asc" } } },
        });
  if (orderId !== null && !order) notFound();
  if (order && !["WAITING", "PARTIAL"].includes(orderState(order))) {
    return (
      <section className="ipos-card ipos-card-body">
        Pesanan {order.number} tidak sedang menunggu barang.{" "}
        <Link href={`/pembelian/pesanan/${order.id}`} className="ipos-link">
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
    basePath: "/pembelian/faktur",
    warehouses,
    today,
    save: saveFaktur,
    history: can(user.role.permissions, "pembelian.view"),
    canPrice: can(user.role.permissions, "item.update"),
    canNewItem: can(user.role.permissions, "item.create"),
    accountOptions: await purchaseAccountOptions(branch.id),
  };
  if (!order)
    return (
      <PurchaseEditor
        {...common}
        initial={{
          ...head,
          supplier: null,
          warehouseId: warehouses[0].id,
          discount: "",
          otherCost: "",
          ...(await purchaseTax()),
          accounts: { otherCostSeparate: false, otherCostFromId: null, otherCostAccountId: null, taxAccountId: null },
          lines: [],
        }}
      />
    );

  const terms = editorTerms(order);
  // biaya lain pesanan hanya diusulkan sekali, pada penerimaan pertama
  if (order.lines.some((l) => l.fulfilledQty.gt(0))) terms.otherCost = "";
  const warehouseId = warehouses.some((w) => w.id === order.warehouseId) ? order.warehouseId! : warehouses[0].id;
  return (
    <PurchaseEditor
      {...common}
      order={{ id: order.id, number: order.number }}
      initial={{
        ...head,
        ...terms,
        accounts: { otherCostSeparate: false, otherCostFromId: null, otherCostAccountId: null, taxAccountId: null },
        supplier: order.supplier,
        warehouseId,
        lines: await receiveLines(branch.id, order.lines, null, limitedBy(user.role, "pokokbeli")),
      }}
    />
  );
}

export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <AppShell
      active="/pembelian/faktur"
      title="Faktur Pembelian Baru"
      description="Disimpan sebagai draf dulu. Stok dan hutang berubah saat diposting."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
