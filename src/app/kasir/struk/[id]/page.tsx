import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { can, requirePermission } from "@/lib/core/auth";
import { readPosSettings, receiptLogo } from "@/lib/pos/pos-settings";
import { prisma } from "@/lib/core/prisma";
import { loadReceipt, readCompany, sampleReceipt } from "@/lib/pos/receipt";
import { Receipt } from "../receipt";
import { Sheet } from "../sheet";

export const metadata: Metadata = { title: "Struk" };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ cetak?: string; ulang?: string }> };

// /kasir/struk/<id nota> atau /kasir/struk/uji. ?cetak=1 langsung mencetak, ?ulang=1 menandai cetak ulang.
async function Isi({ params, searchParams }: Props) {
  const { id: raw } = await params;
  const test = raw === "uji";
  const { user, branch } = await requirePermission(test ? "kasirset.view" : "kasir.view");
  const { cetak, ulang } = await searchParams;
  const settings = await readPosSettings(prisma, branch.id);
  const id = Number(raw);
  if (!test && (!Number.isInteger(id) || id < 1 || id > 2147483647)) notFound();
  const data = test
    ? sampleReceipt(await readCompany(prisma, branch), branch.name, { mode: settings.taxMode, rate: settings.taxRate })
    : await loadReceipt(prisma, branch, id, can(user.role.permissions, "kasir.delete") ? undefined : user.id);
  if (!data) notFound();
  const logo = await receiptLogo(prisma, branch.id, settings);
  return (
    <Sheet paper={settings.paper} auto={cetak === "1"}>
      {Array.from({ length: settings.copies }, (_, i) => (
        <Receipt key={i} data={data} settings={settings} logo={logo} reprint={ulang === "1"} />
      ))}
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
