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
import { depositOf } from "@/lib/purchase/purchase-order";
import { DocTotals } from "../../../doc-totals";
import { pageId } from "../../../editor-data";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ kertas?: string | string[] }> };

// Pesanan untuk dikirim ke supplier: harga pesanan saja, tanpa HPP dan tanpa jumlah yang sudah diterima.
async function Isi({ params, searchParams }: Props) {
  const { branch, user } = await requirePermission("pesananbeli.view");
  const id = pageId((await params).id);
  if (id === null) notFound();
  const paper = paperOf((await searchParams).kertas);
  const d = await prisma.document.findFirst({
    where: { id, branchId: branch.id, type: "PURCHASE_ORDER" },
    include: {
      supplier: true,
      warehouse: { select: { name: true } },
      lines: {
        include: { item: { select: { code: true, name: true } }, itemUnit: { include: { unit: true } } },
        orderBy: { lineNo: "asc" },
      },
    },
  });
  if (!d) notFound();
  const backHref = `/pembelian/pesanan/${d.id}`;
  const company = await readCompany(prisma, branch);
  const dp = d.status === "DRAFT" ? null : await depositOf(prisma, d.id);
  const deposit = dp ? dp.paid.sub(dp.returned) : null;
  const s = d.supplier;
  return (
    <DocPrint
      company={company}
      title="Pesanan Pembelian"
      stamp={stampOf(d.status)}
      paper={paper}
      paperHref={(p) => `${backHref}/cetak${p === "a4" ? "" : `?kertas=${p}`}`}
      backHref={backHref}
      printedBy={printedText(user.username, branch.timezone)}
      facts={[
        ["Nomor", d.number],
        ["Tanggal", tanggal(d.date, branch.timezone)],
        ["Cabang", branch.name],
        ["Kepada", <Party key="s" name={s?.name} lines={[s?.address, s?.city, s?.phone]} />],
        ["Dikirim ke gudang", d.warehouse?.name],
        ["Tanggal kirim", d.deliveryDate && tanggal(d.deliveryDate, branch.timezone)],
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
        }))}
        foot={<DocTotals doc={d} span={6} />}
      />
      <Terbilang value={d.total} />
      {deposit?.gt(0) && (
        <PrintFacts
          className="mt-2"
          facts={[
            ["DP sudah dibayar", `Rp${rp(deposit)}`],
            ["Sisa", `Rp${rp(d.total.sub(deposit))}`],
          ]}
        />
      )}
      <PrintNote note={d.note} />
      <PrintSign
        cols={[
          { title: "Pemesan", name: company.name },
          { title: "Supplier", name: s?.name },
        ]}
      />
    </DocPrint>
  );
}

export default function Page(props: Props) {
  return (
    <AppShell active="/pembelian/pesanan">
      <Suspense fallback={<Skeleton />}>
        <Isi {...props} />
      </Suspense>
    </AppShell>
  );
}
