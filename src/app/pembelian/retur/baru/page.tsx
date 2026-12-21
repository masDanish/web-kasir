import Link from "next/link";
import { EmptyRow, SearchForm } from "@/components/list-parts";
import { rp, tanggal } from "@/lib/core/format";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { openBills } from "@/lib/accounting/settlement";
import { requirePermission } from "@/lib/core/auth";
import { first, readParams } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";
import { loadReturnable } from "@/lib/purchase/purchase-return";
import { editorWarehouses, pageId } from "../../editor-data";
import { saveRetur } from "../actions";
import { purchaseAccountOptions } from "@/lib/purchase/account-options";
import { ReturnForm } from "../return-form";

type Raw = string | string[] | undefined;
type SP = Promise<{ faktur?: Raw; q?: Raw }>;
type Cab = { id: number; timezone: string };

/** Langkah pertama: pilih faktur, atau pindah ke retur tanpa faktur. */
async function PilihFaktur({ branch, q }: { branch: Cab; q: string }) {
  const like = { contains: q, mode: "insensitive" as const };
  const rows = await prisma.document.findMany({
    where: {
      branchId: branch.id,
      type: "PURCHASE",
      status: "POSTED",
      ...(q
        ? {
            OR: [
              { number: like },
              { supplier: { name: like } },
              { lines: { some: { item: { OR: [{ code: like }, { name: like }] } } } },
            ],
          }
        : {}),
    },
    orderBy: { id: "desc" },
    take: 20,
    select: { id: true, number: true, date: true, total: true, supplier: { select: { name: true } } },
  });
  return (
    <section className="ipos-card">
      <div className="ipos-card-title">Pilih faktur yang diretur</div>
      <div className="ipos-card-body flex flex-col gap-4">
        <p>
          Tidak tahu faktur belinya?{" "}
          <Link href="/pembelian/retur/tanpa-faktur" className="ipos-link">
            Retur tanpa faktur
          </Link>
        </p>
        <SearchForm
          q={q}
          placeholder="Nomor faktur, supplier, atau barang"
          label="Cari faktur"
          resetHref={q ? "/pembelian/retur/baru" : undefined}
          autoFocus
        />
        <div className="ipos-table-wrap ipos-table-scroll">
          <table className="ipos-table" aria-label="Faktur yang bisa diretur">
            <thead>
              <tr>
                <th>Nomor</th>
                <th>Tanggal</th>
                <th>Supplier</th>
                <th className="text-right">Total (Rp)</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <EmptyRow span={5}>Tidak ada faktur terposting yang cocok.</EmptyRow>
              ) : (
                rows.map((d) => (
                  <tr key={d.id}>
                    <td>{d.number}</td>
                    <td>{tanggal(d.date, branch.timezone)}</td>
                    <td>{d.supplier?.name ?? "-"}</td>
                    <td className="num">{rp(d.total)}</td>
                    <td>
                      <Link
                        href={`/pembelian/retur/baru?faktur=${d.id}`}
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
            Hanya 20 faktur terbaru yang tampil. Ketik nomor, supplier, atau barang untuk mencari yang lain.
          </p>
        )}
      </div>
    </section>
  );
}

async function Isi({ searchParams }: { searchParams: SP }) {
  const { branch } = await requirePermission("returbeli.create");
  const sp = await searchParams;
  const raw = first(sp.faktur);
  if (!raw) return <PilihFaktur branch={branch} q={readParams(sp).q} />;
  const id = pageId(raw);
  const doc =
    id === null
      ? null
      : await prisma.document.findFirst({
          where: { id, branchId: branch.id, type: "PURCHASE", status: "POSTED" },
          select: { date: true, supplier: { select: { name: true } } },
        });
  if (id === null || !doc) notFound();
  const inv = await loadReturnable(prisma, branch.id, id);
  const warehouses = await editorWarehouses(branch.id);
  const bills = inv.supplierId
    ? await openBills(prisma, "hutang", { branchId: branch.id, partyId: inv.supplierId, take: 200 })
    : [];
  const banks = await prisma.bank.findMany({
    where: { active: true, debitAccountId: { not: null } },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  // hanya nomor seri yang masih ada di gudang yang bisa dikirim balik
  const stock = await prisma.itemSerial.findMany({
    where: { status: "IN_STOCK", OR: inv.lines.map((l) => ({ itemId: l.itemId, serialNo: { in: l.serials } })) },
    select: { itemId: true, serialNo: true, warehouseId: true },
    orderBy: { serialNo: "asc" },
  });
  const rows = inv.lines.map((l) => ({
    id: l.id,
    code: l.code,
    name: l.name,
    unit: l.unitName,
    qty: l.qty.toString(),
    left: l.qty.sub(l.returnedQty).toString(),
    conversion: l.conversion.toString(),
    serials: l.useSerial
      ? stock
          .filter((s) => s.itemId === l.itemId && l.serials.includes(s.serialNo))
          .map((s) => ({ no: s.serialNo, warehouseId: s.warehouseId ?? 0 }))
      : undefined,
  }));
  return (
    <div className="flex flex-col gap-5">
      <Link href="/pembelian/retur/baru" className="ipos-back-link">
        <ArrowLeft size={15} /> Pilih faktur lain
      </Link>
      <p>
        Faktur: <b>{inv.invoiceNumber}</b> · Tanggal: <b>{tanggal(doc.date, branch.timezone)}</b> · Supplier:{" "}
        <b>{doc.supplier?.name ?? "-"}</b> · Sisa hutang: <b>{rp(inv.debt)}</b>
      </p>
      {rows.every((r) => r.left === "0") ? (
        <section className="ipos-card ipos-card-body">Semua barang di faktur ini sudah diretur.</section>
      ) : warehouses.length === 0 ? (
        <section className="ipos-card ipos-card-body">Cabang ini belum punya gudang aktif.</section>
      ) : (
        <ReturnForm
          side="beli"
          save={saveRetur}
          invoiceId={id}
          rows={rows}
          warehouses={warehouses}
          warehouseId={warehouses.some((w) => w.id === inv.warehouseId) ? inv.warehouseId! : warehouses[0].id}
          banks={banks}
          cashAccounts={(await purchaseAccountOptions(branch.id)).cash}
          bills={bills
            .filter((b) => b.id !== id)
            .map((b) => ({
              id: b.id,
              number: b.externalNo ? `${b.externalNo} (${b.number})` : b.number,
              due: b.dueDate ? tanggal(b.dueDate, branch.timezone) : "-",
              balance: b.balance,
            }))}
        />
      )}
    </div>
  );
}

export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <AppShell
      active="/pembelian/retur"
      title="Retur Pembelian Baru"
      description="Barang dikirim balik ke supplier. Retur langsung diposting, tanpa draf."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
