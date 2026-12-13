import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Fact, Info } from "@/components/list-parts";
import { Skeleton } from "@/components/skeleton";
import { can, requirePermission } from "@/lib/core/auth";
import { waktu } from "@/lib/core/format";
import { prisma } from "@/lib/core/prisma";
import { refLabel } from "@/lib/stock/stock-card";
import { pageId } from "../../../pembelian/editor-data";
import { seenHere, SerialBadge } from "../status";

type Params = Promise<{ id: string }>;
/** Halaman rincian dan hak lihat tiap jenis dokumen. */
const PAGES: Record<string, [path: string, menu: string]> = {
  OPENING: ["/saldo-awal", "saldoawal"],
  PURCHASE: ["/pembelian/faktur", "pembelian"],
  PURCHASE_RETURN: ["/pembelian/retur", "returbeli"],
  SALE: ["/penjualan/faktur", "penjualan"],
  POS_SALE: ["/kasir/nota", "kasir"],
  SALES_RETURN: ["/penjualan/retur", "returjual"],
  ITEM_IN: ["/persediaan/masuk", "itemmasuk"],
  ITEM_OUT: ["/persediaan/keluar", "itemkeluar"],
  OPNAME: ["/persediaan/opname", "opname"],
  TRANSFER: ["/persediaan/transfer", "transfer"],
  POINT_REDEEM: ["/poin/tukar", "poin"],
  TRANSFER_TERIMA: ["/persediaan/transfer", "transfer"],
};

async function Isi({ params }: { params: Params }) {
  const { user, branch } = await requirePermission("serial.view");
  const id = pageId((await params).id);
  if (id === null) notFound();
  const s = await prisma.itemSerial.findFirst({
    where: { id, ...seenHere(branch.id) },
    include: {
      item: { select: { code: true, name: true } },
      warehouse: { select: { name: true, isTransit: true, branchId: true } },
      history: {
        include: { warehouse: { select: { name: true, branchId: true, isTransit: true } } },
        orderBy: { id: "desc" },
      },
    },
  });
  if (!s) notFound();
  const numbers = [...new Set(s.history.flatMap((h) => h.refNo ?? []))];
  const who = { select: { username: true } };
  const docs = new Map(
    (
      await prisma.document.findMany({
        where: { number: { in: numbers }, branchId: branch.id },
        include: { user: who, customer: { select: { name: true } }, supplier: { select: { name: true } } },
      })
    ).map((d) => [d.number, { id: d.id, user: d.user.username, party: (d.customer ?? d.supplier)?.name ?? null }]),
  );
  // transfer antar cabang dilihat kedua cabang
  const here = { branchId: branch.id };
  const stockDocs = await prisma.stockDocument.findMany({
    where: {
      number: { in: numbers },
      OR: [here, { type: "TRANSFER", toWarehouse: here }],
    },
    include: { user: who, customer: { select: { name: true } } },
  });
  for (const d of stockDocs)
    docs.set(d.number, { id: d.id, user: d.user?.username ?? "-", party: d.customer?.name ?? null });

  return (
    <div className="flex flex-col gap-5">
      <Link href="/persediaan/serial" className="ipos-back-link">
        <ArrowLeft size={15} /> Kembali ke daftar nomor seri
      </Link>
      <section className="ipos-card">
        <div className="ipos-card-title flex flex-wrap items-center gap-3">
          {s.serialNo} <SerialBadge status={s.status} transit={s.warehouse?.isTransit} />
        </div>
        <div className="ipos-card-body flex flex-col gap-4">
          <Info>
            <Fact label="Item">{s.item.name}</Fact>
            <Fact label="Kode item">{s.item.code}</Fact>
            <Fact label="Gudang">
              {s.warehouse ? (s.warehouse.branchId === branch.id ? s.warehouse.name : "Cabang lain") : "-"}
            </Fact>
          </Info>
          <div className="ipos-table-wrap ipos-table-scroll">
            <table className="ipos-table" aria-label="Riwayat nomor seri">
              <thead>
                <tr>
                  <th>Waktu</th>
                  <th>Transaksi</th>
                  <th>Nomor</th>
                  <th>Pelanggan / supplier</th>
                  <th>Keadaan sesudahnya</th>
                  <th>Gudang</th>
                  <th>Oleh</th>
                </tr>
              </thead>
              <tbody>
                {s.history.map((h) => {
                  const doc = h.refNo ? docs.get(h.refNo) : undefined;
                  const page = PAGES[h.refType.replace(/_VOID$/, "")];
                  return (
                    <tr key={h.id}>
                      <td>{waktu(h.date, branch.timezone)}</td>
                      <td>{refLabel(h.refType)}</td>
                      <td>
                        {!doc ? (
                          <span className="ipos-muted">dokumen cabang lain</span>
                        ) : page && can(user.role.permissions, `${page[1]}.view`) ? (
                          <Link href={`${page[0]}/${doc.id}`} className="ipos-link">
                            {h.refNo}
                          </Link>
                        ) : (
                          h.refNo
                        )}
                      </td>
                      <td>{doc?.party ?? "-"}</td>
                      <td>
                        <SerialBadge status={h.status} transit={h.warehouse?.isTransit} />
                      </td>
                      <td>
                        {h.warehouse ? (h.warehouse.branchId === branch.id ? h.warehouse.name : "Cabang lain") : "-"}
                      </td>
                      <td>{doc?.user ?? "-"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
}

export default function Page({ params }: { params: Params }) {
  return (
    <AppShell active="/persediaan/serial" title="Riwayat Nomor Seri">
      <Suspense fallback={<Skeleton />}>
        <Isi params={params} />
      </Suspense>
    </AppShell>
  );
}
