// Cetakan item masuk, item keluar, dan transfer gudang. Halaman cetak tiap jenis hanya membungkus DocPrintPage.
import { notFound } from "next/navigation";
import {
  DocPrint,
  paperOf,
  PrintLines,
  PrintNote,
  PrintSign,
  printedText,
  stampOf,
  type PrintLine,
} from "@/components/doc-print";
import { Prisma } from "@/generated/prisma/client";
import { requirePermission } from "@/lib/core/auth";
import { limitedBy } from "@/lib/core/limits";
import { rp, tanggal, waktu } from "@/lib/core/format";
import { prisma } from "@/lib/core/prisma";
import { readCompany } from "@/lib/pos/receipt";
import type { FormType } from "@/lib/stock/stock-doc";
import { pageId } from "../pembelian/editor-data";
import { KINDS } from "./kinds";
import { visibleTo, type Params } from "./pages";

export type PrintSearch = Promise<{ kertas?: string | string[] }>;

const D = Prisma.Decimal;

export async function DocPrintPage({
  type,
  params,
  searchParams,
}: {
  type: FormType;
  params: Params;
  searchParams: PrintSearch;
}) {
  const kind = KINDS[type];
  const { user, branch } = await requirePermission(`${kind.menu}.view`);
  const id = pageId((await params).id);
  if (id === null) notFound();
  const paper = paperOf((await searchParams).kertas);
  // sama dengan halaman rincian: cabang tujuan transfer juga boleh melihat dan mencetak kiriman untuknya
  const d = await prisma.stockDocument.findFirst({
    where: { AND: [{ id }, visibleTo(branch.id, type)] },
    include: {
      user: { select: { username: true } },
      receivedBy: { select: { username: true } },
      fromWarehouse: { include: { branch: true } },
      toWarehouse: { include: { branch: true } },
      lines: {
        include: { item: { select: { code: true, name: true } }, itemUnit: { include: { unit: true } } },
        orderBy: { id: "asc" },
      },
    },
  });
  if (!d) notFound();
  const backHref = `${kind.path}/${d.id}`;
  const company = await readCompany(prisma, branch);
  const draft = d.status === "DRAFT";
  const transfer = type === "TRANSFER";
  const cross = transfer && d.toWarehouse?.branchId !== d.branchId;

  // nilai sama dengan halaman rincian: yang benar-benar diposting, atau biaya draf item masuk
  const moves =
    draft || transfer
      ? []
      : await prisma.stockMovement.findMany({
          where: { refType: type, refNo: d.number, qty: type === "ITEM_IN" ? { gt: 0 } : { lt: 0 } },
          select: { stockLineId: true, value: true },
        });
  const values = d.lines.map((l) =>
    transfer
      ? null
      : draft
        ? type === "ITEM_IN"
          ? l.qty.mul(l.cost)
          : null
        : moves.filter((m) => m.stockLineId === l.id).reduce((s, m) => s.add(m.value.abs()), new D(0)),
  );
  const lines: PrintLine[] = d.lines.map((l, i) => ({
    key: l.id,
    item: `${l.item.name} (${l.item.code})`,
    qty: l.qty,
    unit: l.itemUnit.unit.name,
    price: values[i]?.div(l.qty),
    total: values[i] ?? undefined,
    extra: l.serialNos.length > 0 ? `No. seri: ${l.serialNos.join(", ")}` : null,
  }));
  // role yang tidak boleh melihat harga pokok mencetaknya tanpa nilai
  const hideCost = limitedBy(user.role, "pokokmasuk");
  const allValued = values.every((v) => v !== null);
  const wh = (w: typeof d.fromWarehouse) => (w ? `${w.name}${cross ? ` (${w.branch.name})` : ""}` : null);

  return (
    <DocPrint
      company={company}
      title={kind.title}
      stamp={stampOf(d.status)}
      paper={paper}
      paperHref={(p) => `${backHref}/cetak${p === "a4" ? "" : `?kertas=${p}`}`}
      backHref={backHref}
      printedBy={printedText(user.username, branch.timezone)}
      facts={[
        ["Nomor", d.number],
        [draft ? "Tanggal" : "Waktu", draft ? tanggal(d.date, branch.timezone) : waktu(d.date, branch.timezone)],
        ["Cabang", branch.name],
        ...(transfer
          ? ([
              ["Dari gudang", wh(d.fromWarehouse)],
              ["Ke gudang", wh(d.toWarehouse)],
              ["Diterima", d.receivedAt ? waktu(d.receivedAt, branch.timezone) : cross && !draft ? "Belum" : null],
            ] as [string, string | null][])
          : ([["Gudang", (d.toWarehouse ?? d.fromWarehouse)?.name]] as [string, string | undefined][])),
        ["Dibuat oleh", d.user?.username],
      ]}
    >
      {transfer ? (
        // kolom kosong untuk dicentang saat barang diperiksa di gudang tujuan
        <PrintLines lines={lines} money={false} extraHead={{ title: "Diperiksa", cell: () => "" }} />
      ) : hideCost ? (
        <PrintLines lines={lines} money={false} />
      ) : (
        <PrintLines
          lines={lines}
          discount={false}
          priceTitle="Harga pokok per satuan (Rp)"
          foot={
            allValued && (
              <tfoot>
                <tr>
                  <td colSpan={5} style={{ textAlign: "right" }}>
                    <b>Total nilai</b>
                  </td>
                  <td className="num">
                    <b>{rp(values.reduce<Prisma.Decimal>((s, v) => s.add(v!), new D(0)))}</b>
                  </td>
                </tr>
              </tfoot>
            )
          }
        />
      )}
      <PrintNote note={d.note} />
      <PrintSign
        cols={
          transfer
            ? [
                { title: "Dibuat oleh", name: d.user?.username },
                { title: "Dikirim oleh" },
                { title: "Diterima oleh", name: d.receivedBy?.username },
              ]
            : [
                { title: "Dibuat oleh", name: d.user?.username },
                { title: type === "ITEM_IN" ? "Diterima gudang" : "Dikeluarkan gudang" },
                { title: "Mengetahui" },
              ]
        }
      />
    </DocPrint>
  );
}
