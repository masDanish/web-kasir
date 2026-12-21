import Link from "next/link";
import { RotateCcw, Search } from "lucide-react";
import { EmptyRow } from "@/components/list-parts";
import { Pager } from "@/components/pager";
import { diskonBaris, rp, tanggal } from "@/lib/core/format";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import type { Prisma } from "@/generated/prisma/client";
import { requirePermission } from "@/lib/core/auth";
import { startOfLocalDay } from "@/lib/core/dates";
import { first, pageInfo, readParams } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";
import { addDays } from "@/lib/stock/stock-card";

type Raw = string | string[] | undefined;
type SP = Promise<{ item?: Raw; supplier?: Raw; dari?: Raw; sampai?: Raw; urut?: Raw; page?: Raw }>;
type Order = Prisma.DocumentLineOrderByWithRelationInput[];

const newest: Order = [{ document: { date: "desc" } }, { id: "desc" }];
const SORTS: Record<string, { label: string; by: Order }> = {
  "": { label: "Tanggal terbaru", by: newest },
  item: { label: "Barang, lalu tanggal", by: [{ item: { name: "asc" } }, { itemId: "asc" }, ...newest] },
  supplier: {
    label: "Supplier, barang, lalu tanggal",
    by: [{ document: { supplier: { name: "asc" } } }, { item: { name: "asc" } }, { itemId: "asc" }, ...newest],
  },
  murah: { label: "Harga terendah", by: [{ price: "asc" }, ...newest] },
  mahal: { label: "Harga tertinggi", by: [{ price: "desc" }, ...newest] },
};

async function Isi({ searchParams }: { searchParams: SP }) {
  const { branch } = await requirePermission("pembelian.view");
  const sp = await searchParams;
  const text = (v: Raw) => first(v).trim().slice(0, 100);
  const f = {
    item: text(sp.item),
    supplier: text(sp.supplier),
    dari: text(sp.dari),
    sampai: text(sp.sampai),
    urut: text(sp.urut),
  };
  if (!Object.hasOwn(SORTS, f.urut)) f.urut = "";
  const { page } = readParams(sp);
  const like = (v: string) => ({ contains: v, mode: "insensitive" as const });
  const from = f.dari ? startOfLocalDay(f.dari, branch.timezone) : null;
  const nextDay = f.sampai ? addDays(f.sampai, 1) : null;
  const to = nextDay ? startOfLocalDay(nextDay, branch.timezone) : null;
  const badDate = (f.dari && !from) || (f.sampai && !to);

  // kode atau barcode yang persis sama didahulukan, supaya "A1" tidak ikut menampilkan "A10"
  const exact = f.item
    ? await prisma.item.findFirst({
        where: { OR: [{ code: { equals: f.item, mode: "insensitive" } }, { units: { some: { barcode: f.item } } }] },
        select: { id: true },
      })
    : null;
  const where: Prisma.DocumentLineWhereInput = {
    document: {
      branchId: branch.id,
      type: "PURCHASE",
      status: "POSTED",
      ...(from || to ? { date: { ...(from && { gte: from }), ...(to && { lt: to }) } } : {}),
      ...(f.supplier ? { supplier: { OR: [{ name: like(f.supplier) }, { code: like(f.supplier) }] } } : {}),
    },
    ...(exact
      ? { itemId: exact.id }
      : f.item
        ? { item: { OR: [{ code: like(f.item) }, { name: like(f.item) }] } }
        : {}),
  };
  const total = await prisma.documentLine.count({ where });
  const info = await pageInfo(total, page);
  const rows = await prisma.documentLine.findMany({
    where,
    orderBy: SORTS[f.urut].by,
    skip: info.skip,
    take: info.take,
    include: {
      item: { select: { code: true, name: true } },
      itemUnit: { include: { unit: true } },
      document: {
        select: { id: true, number: true, date: true, discount: true, supplier: { select: { name: true } } },
      },
    },
  });
  const link = (p: number) =>
    `/pembelian/harga?${new URLSearchParams({ ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)), page: String(p) })}`;
  return (
    <section className="ipos-card ipos-card-body flex flex-col gap-4">
      <form className="flex flex-col gap-4" role="search">
        <div className="ipos-form-grid">
          <label className="ipos-field">
            <span>Barang</span>
            <input name="item" defaultValue={f.item} maxLength={100} placeholder="Kode, barcode, atau nama" />
          </label>
          <label className="ipos-field">
            <span>Supplier</span>
            <input name="supplier" defaultValue={f.supplier} maxLength={100} placeholder="Kode atau nama" />
          </label>
          <label className="ipos-field">
            <span>Dari tanggal</span>
            <input name="dari" type="date" defaultValue={f.dari} />
          </label>
          <label className="ipos-field">
            <span>Sampai tanggal</span>
            <input name="sampai" type="date" defaultValue={f.sampai} />
          </label>
          <label className="ipos-field">
            <span>Urutkan menurut</span>
            <select key={f.urut} name="urut" defaultValue={f.urut}>
              {Object.entries(SORTS).map(([k, s]) => (
                <option key={k} value={k}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="flex items-center gap-3">
          <button type="submit" className="ipos-btn ipos-btn-primary">
            <Search size={14} /> Tampilkan
          </button>
          <Link href="/pembelian/harga" className="ipos-btn">
            <RotateCcw size={13} /> Reset
          </Link>
          <span className="ipos-table-count">{total.toLocaleString("id-ID")} pembelian</span>
        </div>
      </form>
      {badDate && <p className="ipos-danger-text">Tanggal tidak valid, jadi diabaikan.</p>}
      <div className="ipos-table-wrap ipos-table-scroll">
        <table className="ipos-table" aria-label="History harga beli">
          <thead>
            <tr>
              <th>Item</th>
              <th>Tanggal</th>
              <th>Faktur</th>
              <th>Supplier</th>
              <th className="text-right">Jumlah</th>
              <th className="text-right">Harga (Rp)</th>
              <th>Diskon</th>
              <th className="text-right">HPP per satuan (Rp)</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <EmptyRow span={8}>Belum ada pembelian yang cocok.</EmptyRow>
            ) : (
              rows.map((l) => (
                <tr key={l.id}>
                  <td>
                    {l.item.name} <small className="ipos-muted block">{l.item.code}</small>
                  </td>
                  <td>{tanggal(l.document.date, branch.timezone)}</td>
                  <td>
                    <Link href={`/pembelian/faktur/${l.document.id}`} className="ipos-link">
                      {l.document.number}
                    </Link>
                  </td>
                  <td>{l.document.supplier?.name ?? "-"}</td>
                  <td className="num">
                    {Number(l.qty).toLocaleString("id-ID", { maximumFractionDigits: 4 })} {l.itemUnit.unit.name}
                  </td>
                  <td className="num">{rp(l.price)}</td>
                  <td>
                    {[diskonBaris(l), l.document.discount && `nota ${l.document.discount}`]
                      .filter(Boolean)
                      .join(", ") || "-"}
                  </td>
                  <td className="num">{rp(l.cost.div(l.qty))}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <p className="ipos-muted">
        HPP per satuan sudah dikurangi diskon dan ditambah biaya lain, tanpa pajak. Faktur draf dan yang dibatalkan
        tidak dihitung.
      </p>
      <Pager current={info.current} pages={info.pages} total={total} link={link} />
    </section>
  );
}

export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <AppShell
      active="/pembelian/harga"
      title="History Harga Beli"
      description="Harga tiap barang dari faktur pembelian cabang ini."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
