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
import { DocTotals } from "../../../doc-totals";
import { pageId } from "../../../editor-data";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ kertas?: string | string[] }> };

async function Isi({ params, searchParams }: Props) {
  const { branch, user } = await requirePermission("returbeli.view");
  const id = pageId((await params).id);
  if (id === null) notFound();
  const paper = paperOf((await searchParams).kertas);
  const d = await prisma.document.findFirst({
    where: { id, branchId: branch.id, type: "PURCHASE_RETURN" },
    include: {
      supplier: true,
      warehouse: { select: { name: true } },
      source: { select: { number: true } },
      lines: {
        include: { item: { select: { code: true, name: true } }, itemUnit: { include: { unit: true } } },
        orderBy: { lineNo: "asc" },
      },
      offsetsAsReturn: { select: { amount: true } },
    },
  });
  if (!d) notFound();
  const backHref = `/pembelian/retur/${d.id}`;
  const company = await readCompany(prisma, branch);
  // sama dengan hitungan di halaman rincian
  const offset = d.offsetsAsReturn.reduce((s, o) => s.add(o.amount), new Prisma.Decimal(0));
  const s = d.supplier;
  return (
    <DocPrint
      company={company}
      title="Retur Pembelian"
      stamp={stampOf(d.status)}
      paper={paper}
      paperHref={(p) => `${backHref}/cetak${p === "a4" ? "" : `?kertas=${p}`}`}
      backHref={backHref}
      printedBy={printedText(user.username, branch.timezone)}
      facts={[
        ["Nomor", d.number],
        ["Waktu", waktu(d.date, branch.timezone)],
        ["Cabang", branch.name],
        ["Kepada", <Party key="s" name={s?.name} lines={[s?.address, s?.city, s?.phone]} />],
        ["Faktur", d.source?.number ?? "Tanpa faktur"],
        ["Dari gudang", d.warehouse?.name],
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
          ["Memotong hutang", rp(offset)],
          ["Uang kembali dari supplier", rp(d.total.sub(offset))],
        ]}
      />
      <PrintNote note={d.note} />
      <PrintSign
        cols={[
          { title: "Dikirim oleh", name: company.name },
          { title: "Diterima supplier", name: s?.name },
        ]}
      />
    </DocPrint>
  );
}

export default function Page(props: Props) {
  return (
    <AppShell active="/pembelian/retur">
      <Suspense fallback={<Skeleton />}>
        <Isi {...props} />
      </Suspense>
    </AppShell>
  );
}
