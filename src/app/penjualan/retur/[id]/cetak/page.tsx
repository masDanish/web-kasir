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
import { Prisma } from "@/generated/prisma/client";
import { requirePermission } from "@/lib/core/auth";
import { rp, waktu } from "@/lib/core/format";
import { prisma } from "@/lib/core/prisma";
import { readCompany } from "@/lib/pos/receipt";
import { DocTotals } from "../../../../pembelian/doc-totals";
import { pageId } from "../../../../pembelian/editor-data";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ kertas?: string | string[] }> };

async function Isi({ params, searchParams }: Props) {
  const { branch, user } = await requirePermission("returjual.view");
  const id = pageId((await params).id);
  if (id === null) notFound();
  const paper = paperOf((await searchParams).kertas);
  const d = await prisma.document.findFirst({
    where: { id, branchId: branch.id, type: "SALES_RETURN" },
    include: {
      customer: true,
      warehouse: { select: { name: true } },
      source: { select: { number: true, type: true } },
      lines: {
        include: { item: { select: { code: true, name: true } }, itemUnit: { include: { unit: true } } },
        orderBy: { lineNo: "asc" },
      },
      allocations: { include: { payment: { select: { method: true, direction: true } } } },
      offsetsAsReturn: { select: { amount: true } },
    },
  });
  if (!d) notFound();
  const backHref = `/penjualan/retur/${d.id}`;
  const company = await readCompany(prisma, branch);
  // sama dengan hitungan di halaman rincian
  const offset = d.offsetsAsReturn.reduce((s, o) => s.add(o.amount), new Prisma.Decimal(0));
  const byPoint = d.allocations
    .filter((a) => a.payment.method === "POINT" && a.payment.direction === "OUT")
    .reduce((s, a) => s.add(a.amount), new Prisma.Decimal(0));
  const refund = d.total.sub(offset).sub(byPoint);
  const c = d.customer;
  return (
    <DocPrint
      company={company}
      title="Retur Penjualan"
      stamp={stampOf(d.status)}
      paper={paper}
      paperHref={(p) => `${backHref}/cetak${p === "a4" ? "" : `?kertas=${p}`}`}
      backHref={backHref}
      printedBy={printedText(user.username, branch.timezone)}
      facts={[
        ["Nomor", d.number],
        ["Waktu", waktu(d.date, branch.timezone)],
        ["Cabang", branch.name],
        ["Pelanggan", <Party key="c" name={c?.name ?? "Umum"} lines={[c?.address, c?.city, c?.phone]} />],
        [d.source?.type === "POS_SALE" ? "Nota kasir" : "Faktur", d.source?.number ?? "Tanpa faktur"],
        ["Gudang", d.warehouse?.name],
      ]}
    >
      <PrintLines
        discount={false}
        priceTitle="Nilai per satuan (Rp)"
        lines={d.lines.map((l) => ({
          key: l.id,
          item: `${l.item.name} (${l.item.code})`,
          qty: l.qty,
          unit: l.itemUnit.unit.name,
          price: l.price,
          total: l.total,
          extra: l.serialNos.length > 0 ? `No. seri: ${l.serialNos.join(", ")}` : null,
        }))}
        foot={<DocTotals doc={d} span={5} />}
      />
      <Terbilang value={d.total} />
      <PrintFacts
        className="mt-2"
        facts={[
          ["Memotong piutang", rp(offset)],
          ["Kembali sebagai poin", byPoint.gt(0) ? rp(byPoint) : null],
          ["Uang kembali ke pelanggan", rp(refund)],
        ]}
      />
      <PrintNote note={d.note} />
      <PrintSign
        cols={[
          { title: "Diterima oleh", name: company.name },
          { title: "Pelanggan", name: c?.name },
        ]}
      />
    </DocPrint>
  );
}

export default function Page(props: Props) {
  return (
    <AppShell active="/penjualan/retur">
      <Suspense fallback={<Skeleton />}>
        <Isi {...props} />
      </Suspense>
    </AppShell>
  );
}
