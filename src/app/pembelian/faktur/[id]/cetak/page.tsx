import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import {
  DocPrint,
  Party,
  paperOf,
  PrintFacts,
  PrintLines,
  PrintNote,
  PrintSign,
  printedText,
  stampOf,
  Terbilang,
} from "@/components/doc-print";
import { Skeleton } from "@/components/skeleton";
import { requirePermission } from "@/lib/core/auth";
import { diskonBaris, rp, tanggal } from "@/lib/core/format";
import { prisma } from "@/lib/core/prisma";
import { readCompany } from "@/lib/pos/receipt";
import { payableOf } from "@/lib/purchase/purchase-invoice";
import { DocTotals } from "../../../doc-totals";
import { pageId } from "../../../editor-data";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ kertas?: string | string[] }> };

// Arsip penerimaan barang dari supplier. HPP tidak dicetak: lembar ini bisa dibawa ke gudang.
async function Isi({ params, searchParams }: Props) {
  const { branch, user } = await requirePermission("pembelian.view");
  const id = pageId((await params).id);
  if (id === null) notFound();
  const paper = paperOf((await searchParams).kertas);
  const d = await prisma.document.findFirst({
    where: { id, branchId: branch.id, type: "PURCHASE" },
    include: {
      supplier: true,
      warehouse: { select: { name: true } },
      source: { select: { number: true } },
      lines: {
        include: { item: { select: { code: true, name: true } }, itemUnit: { include: { unit: true } } },
        orderBy: { lineNo: "asc" },
      },
    },
  });
  if (!d) notFound();
  const backHref = `/pembelian/faktur/${d.id}`;
  const company = await readCompany(prisma, branch);
  const due = d.status === "DRAFT" ? null : await payableOf(prisma, d.id);
  const s = d.supplier;
  const money = (v: { isZero(): boolean }, text: string) => (v.isZero() ? null : text);
  return (
    <DocPrint
      company={company}
      title="Faktur Pembelian"
      stamp={stampOf(d.status)}
      paper={paper}
      paperHref={(p) => `${backHref}/cetak${p === "a4" ? "" : `?kertas=${p}`}`}
      backHref={backHref}
      printedBy={printedText(user.username, branch.timezone)}
      facts={[
        ["Nomor", d.number],
        ["Tanggal", tanggal(d.date, branch.timezone)],
        ["Jatuh tempo", d.dueDate ? tanggal(d.dueDate, branch.timezone) : null],
        ["Cabang", branch.name],
        ["Supplier", <Party key="s" name={s?.name} lines={[s?.address, s?.city, s?.phone]} />],
        ["Pesanan", d.source?.number],
        ["Gudang", d.warehouse?.name],
      ]}
    >
      <PrintLines
        lines={d.lines.map((l) => ({
          key: l.id,
          item: `${l.item.name} (${l.item.code})`,
          qty: l.qty,
          unit: l.itemUnit.unit.name,
          price: l.price,
          discount: diskonBaris(l),
          total: l.total,
          extra: l.serialNos.length > 0 ? `No. seri: ${l.serialNos.join(", ")}` : null,
        }))}
        foot={<DocTotals doc={d} span={6} />}
      />
      <Terbilang value={d.total} />
      {due && (
        <PrintFacts
          className="mt-2"
          facts={[
            ["Dipotong DP", money(due.deposit, rp(due.deposit))],
            ["Sudah dibayar", money(due.paid, rp(due.paid))],
            ["Potongan", money(due.discount, rp(due.discount))],
            ["Dipotong retur", money(due.returned, rp(due.returned))],
            ["Sisa hutang", due.balance.gt(0) ? `Rp${rp(due.balance)}` : "Lunas"],
          ]}
        />
      )}
      <PrintNote note={d.note} />
      <PrintSign
        cols={[
          { title: "Diterima oleh", name: company.name },
          { title: "Supplier", name: s?.name },
        ]}
      />
    </DocPrint>
  );
}

export default function Page(props: Props) {
  return (
    <AppShell active="/pembelian/faktur">
      <Suspense fallback={<Skeleton />}>
        <Isi {...props} />
      </Suspense>
    </AppShell>
  );
}
