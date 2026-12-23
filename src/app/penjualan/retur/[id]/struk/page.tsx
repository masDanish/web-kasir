import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requirePermission } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";
import { readPosSettings, receiptLogo } from "@/lib/pos/pos-settings";
import { loadReturnReceipt } from "@/lib/pos/receipt";
import { Receipt } from "../../../../kasir/struk/receipt";
import { Sheet } from "../../../../kasir/struk/sheet";
import { pageId } from "../../../../pembelian/editor-data";

export const metadata: Metadata = { title: "Struk retur" };

type Props = { params: Promise<{ id: string }> };

/** Retur penjualan di kertas struk. Lebar kertas dan teksnya mengikuti Pengaturan Kasir cabang. */
async function Isi({ params }: Props) {
  const { branch } = await requirePermission("returjual.view");
  const id = pageId((await params).id);
  const data = id === null ? null : await loadReturnReceipt(prisma, branch, id);
  if (!data) notFound();
  const settings = await readPosSettings(prisma, branch.id);
  return (
    <Sheet paper={settings.paper} auto={false}>
      <Receipt data={data} settings={settings} logo={await receiptLogo(prisma, branch.id, settings)} />
    </Sheet>
  );
}

export default function Page(props: Props) {
  return (
    <Suspense fallback={null}>
      <Isi {...props} />
    </Suspense>
  );
}
