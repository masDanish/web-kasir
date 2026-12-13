import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { requirePermission } from "@/lib/core/auth";
import { first, readParams } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";
import { loadSold } from "@/lib/sales/sales-return";
import { rp } from "../../../kasir/shift/summary";
import { pageId } from "../../../pembelian/editor-data";
import { tanggal } from "../../../pembelian/pesanan/parts";
import { ReturnForm } from "../../../pembelian/retur/return-form";
import { saveRetur } from "../actions";

type Raw = string | string[] | undefined;
type SP = Promise<{ faktur?: Raw; q?: Raw }>;
const TYPES: ("SALE" | "POS_SALE")[] = ["SALE", "POS_SALE"];
type Cab = { id: number; timezone: string };

/** Langkah pertama: pilih faktur atau nota kasir. Retur tanpa bukti penjualan tidak didukung. */
async function PilihFaktur({ branch, q }: { branch: Cab; q: string }) {
  const like = { contains: q, mode: "insensitive" as const };
  const rows = await prisma.document.findMany({
    where: {
      branchId: branch.id,
      type: { in: TYPES },
      status: "POSTED",
      ...(q
        ? {
            OR: [
              { number: like },
              { customer: { name: like } },
              { lines: { some: { item: { OR: [{ code: like }, { name: like }] } } } },
            ],
          }
        : {}),
    },
    orderBy: { id: "desc" },
    take: 20,
    select: { id: true, number: true, date: true, total: true, type: true, customer: { select: { name: true } } },
  });
  return (
    <section className="ipos-card">
      <div className="ipos-card-title">Pilih penjualan yang diretur</div>
      <div className="ipos-card-body flex flex-col gap-4">
        <form className="ipos-table-search" role="search">
          <input
            name="q"
            defaultValue={q}
            maxLength={100}
            autoFocus
            placeholder="Nomor faktur atau nota, pelanggan, atau barang"
            aria-label="Cari penjualan"
          />
          <button type="submit" className="ipos-btn">
            Cari
          </button>
        </form>
        <div className="ipos-table-wrap ipos-table-scroll">
          <table className="ipos-table" aria-label="Penjualan yang bisa diretur">
            <thead>
              <tr>
                <th>Nomor</th>
                <th>Jenis</th>
                <th>Tanggal</th>
                <th>Pelanggan</th>
                <th className="text-right">Total (Rp)</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={6}>Tidak ada penjualan terposting yang cocok.</td>
                </tr>
              ) : (
                rows.map((d) => (
                  <tr key={d.id}>
                    <td>{d.number}</td>
                    <td>{d.type === "SALE" ? "Faktur" : "Nota kasir"}</td>
                    <td>{tanggal(d.date, branch.timezone)}</td>
                    <td>{d.customer?.name ?? "Umum"}</td>
                    <td className="num">{rp(d.total)}</td>
                    <td>
                      <Link
                        href={`/penjualan/retur/baru?faktur=${d.id}`}
                        className="ipos-link"
                        aria-label={`Pilih ${d.number}`}
                      >
                        Pilih
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {rows.length === 20 && (
          <p className="ipos-muted">
            Hanya 20 penjualan terbaru yang tampil. Ketik nomor, pelanggan, atau barang untuk mencari yang lain.
          </p>
        )}
      </div>
    </section>
  );
}

async function Isi({ searchParams }: { searchParams: SP }) {
  const { branch } = await requirePermission("returjual.create");
  const sp = await searchParams;
  const raw = first(sp.faktur);
  if (!raw) return <PilihFaktur branch={branch} q={readParams(sp).q} />;
  const id = pageId(raw);
  const doc =
    id === null
      ? null
      : await prisma.document.findFirst({
          where: { id, branchId: branch.id, type: { in: TYPES }, status: "POSTED" },
          select: {
            date: true,
            type: true,
            customer: { select: { name: true } },
            warehouse: { select: { id: true, name: true } },
          },
        });
  if (id === null || !doc) notFound();
  const sold = await loadSold(prisma, branch.id, id);
  const images = new Map(
    (
      await prisma.itemImage.findMany({
        where: { itemId: { in: sold.lines.map((l) => l.itemId) } },
        select: { itemId: true, updatedAt: true },
      })
    ).map((i) => [i.itemId, i.updatedAt.getTime()]),
  );
  const banks = await prisma.bank.findMany({
    where: { active: true, debitAccountId: { not: null } },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  const rows = sold.lines.map((l) => ({
    id: l.id,
    code: l.code,
    name: l.name,
    unit: l.unitName,
    qty: l.qty.toString(),
    left: l.qty.sub(l.returnedQty).toString(),
    image: { itemId: l.itemId, version: images.get(l.itemId) ?? null },
  }));
  return (
    <div className="flex flex-col gap-5">
      <Link href="/penjualan/retur/baru" className="ipos-back-link">
        <ArrowLeft size={15} /> Pilih penjualan lain
      </Link>
      <p>
        {doc.type === "SALE" ? "Faktur" : "Nota kasir"}: <b>{sold.number}</b> · Tanggal:{" "}
        <b>{tanggal(doc.date, branch.timezone)}</b> · Pelanggan: <b>{doc.customer?.name ?? "Umum"}</b> · Sisa piutang:{" "}
        <b>{rp(sold.debt)}</b>
      </p>
      {rows.every((r) => r.left === "0") ? (
        <section className="ipos-card ipos-card-body">Semua barang di penjualan ini sudah diretur.</section>
      ) : (
        <ReturnForm
          side="jual"
          save={saveRetur}
          invoiceId={id}
          rows={rows}
          warehouses={doc.warehouse ? [doc.warehouse] : []}
          warehouseId={sold.warehouseId}
          banks={banks}
          refundNote={
            doc.type === "POS_SALE"
              ? "Uang retur tidak mengurangi hitungan laci shift. Bila uangnya diambil dari laci, catat juga sebagai kas keluar di Shift Kasir."
              : undefined
          }
        />
      )}
    </div>
  );
}

export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <AppShell
      active="/penjualan/retur"
      title="Retur Penjualan Baru"
      description="Barang dikembalikan pelanggan. Retur langsung diposting, tanpa draf."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
