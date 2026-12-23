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
  Terbilang,
  type Paper,
} from "@/components/doc-print";
import { Skeleton } from "@/components/skeleton";
import { requirePermission } from "@/lib/core/auth";
import { diskonBaris, rp, tanggal } from "@/lib/core/format";
import { prisma } from "@/lib/core/prisma";
import { readCompany } from "@/lib/pos/receipt";
import { previewSalesDraft } from "@/lib/sales/sales";
import { salesDepositOf } from "@/lib/sales/sales-order";
import { DocTotals } from "../../../../pembelian/doc-totals";
import { pageId } from "../../../../pembelian/editor-data";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ jenis?: string | string[]; kertas?: string | string[] }>;
};

// Satu dokumen, dua cetakan: pesanan penjualan (bawaan) atau penawaran harga (?jenis=penawaran).
async function Isi({ params, searchParams }: Props) {
  const { branch, user } = await requirePermission("pesananjual.view");
  const id = pageId((await params).id);
  if (id === null) notFound();
  const query = await searchParams;
  const offer = query.jenis === "penawaran";
  const paper = paperOf(query.kertas);
  const d = await prisma.document.findFirst({
    where: { id, branchId: branch.id, type: "SALES_ORDER" },
    include: {
      customer: true,
      sales: { include: { salesperson: { select: { name: true } } }, orderBy: { position: "asc" } },
      lines: {
        include: { item: { select: { code: true, name: true } }, itemUnit: { include: { unit: true } } },
        orderBy: { lineNo: "asc" },
      },
    },
  });
  if (!d) notFound();
  const draft = d.status === "DRAFT" ? await previewSalesDraft(prisma, branch.timezone, d) : null;
  const backHref = `/penjualan/pesanan/${d.id}`;
  // angka lama jangan sampai terkirim ke pelanggan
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
  const dp = await salesDepositOf(prisma, d.id);
  const deposit = dp.paid.sub(dp.returned);
  // penawaran memang dibuat dari draf, jadi hanya pesanan yang diberi cap DRAF
  const stamp = d.status === "VOID" ? "BATAL" : d.status === "DRAFT" && !offer ? "DRAF" : null;
  const c = d.customer;
  const href = (o: boolean, p: Paper) => {
    const q = new URLSearchParams();
    if (o) q.set("jenis", "penawaran");
    if (p !== "a4") q.set("kertas", p);
    const s = q.toString();
    return `/penjualan/pesanan/${d.id}/cetak${s ? `?${s}` : ""}`;
  };
  return (
    <DocPrint
      company={company}
      title={offer ? "Penawaran Harga" : "Pesanan Penjualan"}
      stamp={stamp}
      paper={paper}
      paperHref={(p) => href(offer, p)}
      backHref={backHref}
      printedBy={printedText(user.username, branch.timezone)}
      toolbar={
        <Link href={href(!offer, paper)} replace className="ipos-btn">
          {offer ? "Ganti ke pesanan" : "Ganti ke penawaran harga"}
        </Link>
      }
      facts={[
        ["Nomor", d.number],
        ["Tanggal", tanggal(d.date, branch.timezone)],
        ["Tanggal kirim", d.deliveryDate && tanggal(d.deliveryDate, branch.timezone)],
        ["Cabang", branch.name],
        ["Kepada", <Party key="c" name={c?.name} lines={[c?.address, c?.city, c?.phone]} />],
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
          };
        })}
        foot={<DocTotals doc={d} span={6} />}
      />
      <Terbilang value={d.total} />
      {!offer && deposit.gt(0) && (
        <PrintFacts
          className="mt-2"
          facts={[
            ["DP diterima", `Rp${rp(deposit)}`],
            ["Sisa yang harus dibayar", `Rp${rp(d.total.sub(deposit))}`],
          ]}
        />
      )}
      <PrintNote note={d.note} />
      <PrintSign
        cols={[
          { title: "Hormat kami", name: company.name },
          { title: offer ? "Menyetujui" : "Pemesan", name: c?.name },
        ]}
      />
    </DocPrint>
  );
}

export default function Page(props: Props) {
  return (
    <AppShell active="/penjualan/pesanan">
      <Suspense fallback={<Skeleton />}>
        <Isi {...props} />
      </Suspense>
    </AppShell>
  );
}
