import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { DocPrint, paperOf, PrintNote, PrintSign, printedText, stampOf, type Paper } from "@/components/doc-print";
import { Skeleton } from "@/components/skeleton";
import { Prisma } from "@/generated/prisma/client";
import { requirePermission } from "@/lib/core/auth";
import { rp, waktu } from "@/lib/core/format";
import { prisma } from "@/lib/core/prisma";
import { readCompany } from "@/lib/pos/receipt";
import { opnameDiff, serialDiff } from "@/lib/stock/stock-opname";
import { pageId } from "../../../../pembelian/editor-data";
import { OPNAME } from "../../../kinds";
import { angka, type Params } from "../../../pages";

type Props = { params: Params; searchParams: Promise<{ kertas?: string | string[]; stok?: string | string[] }> };
const D = Prisma.Decimal;
const signed = (v: Prisma.Decimal, text: string) => (v.isZero() || v.isNegative() ? text : `+${text}`);

// Draf: lembar hitung kosong untuk dibawa ke gudang. Stok sistem disembunyikan supaya penghitung tidak mencontek,
// kecuali diminta (?stok=1). Sesudah posting: hasil opname dengan selisih dan nilainya.
async function Isi({ params, searchParams }: Props) {
  const { user, branch } = await requirePermission("opname.view");
  const id = pageId((await params).id);
  if (id === null) notFound();
  const query = await searchParams;
  const paper = paperOf(query.kertas);
  const showStock = query.stok === "1";
  const d = await prisma.stockDocument.findFirst({
    where: { id, type: "OPNAME", branchId: branch.id },
    include: {
      user: { select: { username: true } },
      toWarehouse: { select: { name: true } },
      lines: {
        include: {
          item: {
            select: {
              code: true,
              name: true,
              useSerial: true,
              units: { include: { unit: true }, where: { conversion: 1 }, take: 1 },
            },
          },
          itemUnit: { include: { unit: true } },
        },
        orderBy: { id: "asc" },
      },
    },
  });
  if (!d) notFound();
  const backHref = `${OPNAME.path}/${d.id}`;
  const company = await readCompany(prisma, branch);
  const draft = d.status === "DRAFT";
  const base = (l: (typeof d.lines)[number]) => l.item.units[0]?.unit.name ?? "";
  const href = (p: Paper, stock: boolean) => {
    const q = new URLSearchParams();
    if (p !== "a4") q.set("kertas", p);
    if (stock) q.set("stok", "1");
    const s = q.toString();
    return `${backHref}/cetak${s ? `?${s}` : ""}`;
  };
  const common = {
    company,
    stamp: draft ? null : stampOf(d.status),
    paper,
    backHref,
    printedBy: printedText(user.username, branch.timezone),
  };
  const facts: [string, string | undefined][] = [
    ["Nomor", d.number],
    [draft ? "Dibuka" : "Waktu posting", waktu(d.date, branch.timezone)],
    ["Cabang", branch.name],
    ["Gudang", d.toWarehouse?.name],
    ["Dibuat oleh", d.user?.username],
  ];

  if (draft) {
    const balances = showStock
      ? await prisma.stockBalance.findMany({
          where: { warehouseId: d.toWarehouseId!, itemId: { in: d.lines.map((l) => l.itemId) } },
          select: { itemId: true, qty: true },
        })
      : [];
    const stock = new Map(balances.map((b) => [b.itemId, b.qty]));
    return (
      <DocPrint
        {...common}
        title="Lembar Hitung Stok Opname"
        paperHref={(p) => href(p, showStock)}
        toolbar={
          <Link href={href(paper, !showStock)} replace className="ipos-btn">
            {showStock ? "Sembunyikan stok sistem" : "Tampilkan stok sistem"}
          </Link>
        }
        facts={[...facts, ["Stok sistem", showStock ? `per ${waktu(new Date(), branch.timezone)}` : undefined]]}
      >
        {d.lines.length === 0 ? (
          <p className="text-sm">Lembar ini belum berisi barang. Muat barang lebih dulu di halaman rincian.</p>
        ) : (
          <table className="report-table" aria-label="Lembar hitung">
            <thead>
              <tr>
                <th style={{ width: 32 }}>No</th>
                <th>Kode</th>
                <th>Item</th>
                <th>Satuan dasar</th>
                {showStock && <th className="num">Stok sistem</th>}
                <th style={{ width: "18%" }}>Jumlah fisik</th>
                <th style={{ width: "22%" }}>Keterangan</th>
              </tr>
            </thead>
            <tbody>
              {d.lines.map((l, i) => (
                <tr key={l.id}>
                  <td>{i + 1}</td>
                  <td>{l.item.code}</td>
                  <td>
                    {l.item.name}
                    {l.item.useSerial && <div style={{ fontSize: 10, marginTop: 14 }}>No. seri ditemukan:</div>}
                  </td>
                  <td>{base(l)}</td>
                  {showStock && <td className="num">{angka(stock.get(l.itemId) ?? new D(0))}</td>}
                  <td style={{ height: 28 }} />
                  <td />
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <PrintNote note={d.note} />
        <PrintSign cols={[{ title: "Penghitung" }, { title: "Pemeriksa" }, { title: "Mengetahui" }]} />
      </DocPrint>
    );
  }

  const moves = await prisma.stockMovement.findMany({
    where: { refType: "OPNAME", refNo: d.number },
    select: { stockLineId: true, value: true },
  });
  // barang berseri bisa punya dua mutasi: yang hilang dan yang lebih
  const values = new Map<number | null, Prisma.Decimal>();
  for (const m of moves) values.set(m.stockLineId, (values.get(m.stockLineId) ?? new D(0)).add(m.value));
  const total = moves.reduce((s, m) => s.add(m.value), new D(0));
  return (
    <DocPrint {...common} title="Hasil Stok Opname" paperHref={(p) => href(p, false)} facts={facts}>
      <table className="report-table" aria-label="Hasil opname">
        <thead>
          <tr>
            <th style={{ width: 32 }}>No</th>
            <th>Item</th>
            <th className="num">Jumlah fisik</th>
            <th className="num">Stok sistem</th>
            <th className="num">Selisih</th>
            <th className="num">Nilai selisih (Rp)</th>
          </tr>
        </thead>
        <tbody>
          {d.lines.map((l, i) => {
            const diff = opnameDiff(l);
            const { missing, extra } = serialDiff(l);
            const value = values.get(l.id) ?? new D(0);
            return (
              <tr key={l.id}>
                <td>{i + 1}</td>
                <td>
                  {l.item.name} ({l.item.code})
                  {missing.length > 0 && <div style={{ fontSize: 10 }}>Tidak ditemukan: {missing.join(", ")}</div>}
                  {extra.length > 0 && <div style={{ fontSize: 10 }}>Lebih: {extra.join(", ")}</div>}
                </td>
                <td className="num">{diff === null ? "-" : `${angka(l.qty)} ${l.itemUnit.unit.name}`}</td>
                <td className="num">{l.systemQty === null ? "-" : `${angka(l.systemQty)} ${base(l)}`}</td>
                <td className="num">
                  {diff === null ? "-" : diff.isZero() ? "cocok" : signed(diff, `${angka(diff)} ${base(l)}`)}
                </td>
                <td className="num">{signed(value, rp(value))}</td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={5} style={{ textAlign: "right" }}>
              <b>Total nilai selisih</b>
            </td>
            <td className="num">
              <b>{signed(total, rp(total))}</b>
            </td>
          </tr>
        </tfoot>
      </table>
      <PrintNote note={d.note} />
      <PrintSign cols={[{ title: "Penghitung" }, { title: "Pemeriksa" }, { title: "Mengetahui" }]} />
    </DocPrint>
  );
}

export default function Page(props: Props) {
  return (
    <AppShell active={OPNAME.path}>
      <Suspense fallback={<Skeleton />}>
        <Isi {...props} />
      </Suspense>
    </AppShell>
  );
}
