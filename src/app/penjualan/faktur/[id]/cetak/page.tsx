import Link from "next/link";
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
import { receivableOf } from "@/lib/sales/receivable";
import { previewSalesDraft } from "@/lib/sales/sales";
import { DocTotals } from "../../../../pembelian/doc-totals";
import { pageId } from "../../../../pembelian/editor-data";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ kertas?: string | string[] }> };

async function Isi({ params, searchParams }: Props) {
  const { branch, user } = await requirePermission("penjualan.view");
  const id = pageId((await params).id);
  if (id === null) notFound();
  const paper = paperOf((await searchParams).kertas);
  const d = await prisma.document.findFirst({
    where: { id, branchId: branch.id, type: "SALE" },
    include: {
      customer: true,
      source: { include: { lines: { orderBy: { lineNo: "asc" } }, sales: { orderBy: { position: "asc" } } } },
      sales: { include: { salesperson: { select: { name: true } } }, orderBy: { position: "asc" } },
      lines: {
        include: { item: { select: { code: true, name: true } }, itemUnit: { include: { unit: true } } },
        orderBy: { lineNo: "asc" },
      },
    },
  });
  if (!d) notFound();
  const backHref = `/penjualan/faktur/${d.id}`;
  const draft = d.status === "DRAFT" ? await previewSalesDraft(prisma, branch.timezone, d, d.source) : null;
  // angka draf yang sudah tidak berlaku jangan sampai terkirim ke pelanggan
  if (draft?.problem)
    return (
      <section className="ipos-card ipos-card-body flex flex-col gap-3">
        <p className="ipos-danger-text" role="alert">
          Belum bisa dicetak. {draft.problem}
        </p>
        <Link href={backHref} className="ipos-link">
          Kembali ke rincian
        </Link>
      </section>
    );
  const company = await readCompany(prisma, branch);
  const due = draft ? null : await receivableOf(prisma, d.id);
  const c = d.customer;
  const money = (v: { isZero(): boolean }, text: string) => (v.isZero() ? null : text);
  return (
    <DocPrint
      company={company}
      title="Faktur Penjualan"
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
        ["Kepada", <Party key="c" name={c?.name ?? "Umum"} lines={[c?.address, c?.city, c?.phone]} />],
        ["Pesanan", d.source?.number],
        ["Sales", d.sales.map((s) => s.salesperson.name).join(", ")],
      ]}
    >
      <PrintLines
        lines={d.lines.map((l, i) => {
          const x = draft?.lines[i] ?? l;
          return {
            key: l.id,
            item: `${l.item.name} (${l.item.code})`,
            qty: l.qty,
            unit: l.itemUnit.unit.name,
            price: x.price,
            discount: diskonBaris(x),
            total: x.total,
            extra: l.serialNos.length > 0 ? `No. seri: ${l.serialNos.join(", ")}` : null,
          };
        })}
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
            ["Sisa tagihan", due.balance.gt(0) ? `Rp${rp(due.balance)}` : "Lunas"],
          ]}
        />
      )}
      <PrintNote note={d.note} />
      <PrintSign
        cols={[
          { title: "Hormat kami", name: company.name },
          { title: "Penerima", name: c?.name },
        ]}
      />
    </DocPrint>
  );
}

export default function Page(props: Props) {
  return (
    <AppShell active="/penjualan/faktur">
      <Suspense fallback={<Skeleton />}>
        <Isi {...props} />
      </Suspense>
    </AppShell>
  );
}
