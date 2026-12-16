import Link from "next/link";
import { RotateCcw, Search } from "lucide-react";
import { EmptyRow } from "@/components/list-parts";
import { Pager } from "@/components/pager";
import { diskonBaris, rp, tanggal } from "@/lib/core/format";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import type { Prisma } from "@/generated/prisma/client";
import { can, requirePermission } from "@/lib/core/auth";
import { startOfLocalDay } from "@/lib/core/dates";
import { first, pageInfo, readParams } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";
import { addDays } from "@/lib/stock/stock-card";

type Raw = string | string[] | undefined;
type SP = Promise<{ item?: Raw; pelanggan?: Raw; sales?: Raw; dari?: Raw; sampai?: Raw; urut?: Raw; page?: Raw }>;
type Order = Prisma.DocumentLineOrderByWithRelationInput[];

const newest: Order = [{ document: { date: "desc" } }, { id: "desc" }];
const SORTS: Record<string, { label: string; by: Order }> = {
  "": { label: "Tanggal terbaru", by: newest },
  item: { label: "Barang, lalu tanggal", by: [{ item: { name: "asc" } }, { itemId: "asc" }, ...newest] },
  pelanggan: {
    label: "Pelanggan, barang, lalu tanggal",
    by: [{ document: { customer: { name: "asc" } } }, { item: { name: "asc" } }, { itemId: "asc" }, ...newest],
  },
  murah: { label: "Harga terendah", by: [{ price: "asc" }, ...newest] },
  mahal: { label: "Harga tertinggi", by: [{ price: "desc" }, ...newest] },
};

async function Isi({ searchParams }: { searchParams: SP }) {
  const { user, branch } = await requirePermission("penjualan.view");
  const sp = await searchParams;
  const text = (v: Raw) => first(v).trim().slice(0, 100);
  const f = {
    item: text(sp.item),
    pelanggan: text(sp.pelanggan),
    sales: /^\d{1,9}$/.test(text(sp.sales)) ? text(sp.sales) : "",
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
      type: { in: ["SALE", "POS_SALE"] },
      status: "POSTED",
      ...(from || to ? { date: { ...(from && { gte: from }), ...(to && { lt: to }) } } : {}),
      ...(f.pelanggan ? { customer: { OR: [{ name: like(f.pelanggan) }, { code: like(f.pelanggan) }] } } : {}),
      ...(f.sales ? { sales: { some: { salespersonId: Number(f.sales) } } } : {}),
    },
    ...(exact
      ? { itemId: exact.id }
      : f.item
        ? { item: { OR: [{ code: like(f.item) }, { name: like(f.item) }] } }
        : {}),
  };
  const salespeople = await prisma.salesperson.findMany({
    select: { id: true, name: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });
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
        select: {
          id: true,
          number: true,
          date: true,
          discount: true,
          type: true,
          userId: true,
          customer: { select: { name: true } },
          sales: { select: { salesperson: { select: { name: true } } }, orderBy: { position: "asc" } },
        },
      },
    },
  });
  const allow = (p: string) => can(user.role.permissions, p);
  // kasir hanya boleh membuka nota miliknya, sama dengan aturan di halaman nota
  const href = (d: { id: number; type: string; userId: number }) =>
    d.type === "SALE"
      ? `/penjualan/faktur/${d.id}`
      : allow("kasir.view") && (allow("kasir.delete") || d.userId === user.id)
        ? `/kasir/nota/${d.id}`
        : null;
  const link = (p: number) =>
    `/penjualan/harga?${new URLSearchParams({ ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)), page: String(p) })}`;
  return (
    <section className="ipos-card ipos-card-body flex flex-col gap-4">
      <form className="flex flex-col gap-4" role="search">
        <div className="ipos-form-grid">
          <label className="ipos-field">
            <span>Barang</span>
            <input name="item" defaultValue={f.item} maxLength={100} placeholder="Kode, barcode, atau nama" />
          </label>
          <label className="ipos-field">
            <span>Pelanggan</span>
            <input name="pelanggan" defaultValue={f.pelanggan} maxLength={100} placeholder="Kode atau nama" />
          </label>
          <label className="ipos-field">
            <span>Sales</span>
            <select key={f.sales} name="sales" defaultValue={f.sales}>
              <option value="">Semua sales</option>
              {salespeople.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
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
          <Link href="/penjualan/harga" className="ipos-btn">
            <RotateCcw size={13} /> Reset
          </Link>
          <span className="ipos-table-count">{total.toLocaleString("id-ID")} penjualan</span>
        </div>
      </form>
      {badDate && <p className="ipos-danger-text">Tanggal tidak valid, jadi diabaikan.</p>}
      <div className="ipos-table-wrap ipos-table-scroll">
        <table className="ipos-table" aria-label="History harga jual">
          <thead>
            <tr>
              <th>Item</th>
              <th>Tanggal</th>
              <th>Faktur atau nota</th>
              <th>Pelanggan</th>
              <th>Sales</th>
              <th className="text-right">Jumlah</th>
              <th className="text-right">Harga (Rp)</th>
              <th>Diskon (%)</th>
              <th className="text-right">Harga bersih (Rp)</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <EmptyRow span={9}>Belum ada penjualan yang cocok.</EmptyRow>
            ) : (
              rows.map((l) => {
                const to = href(l.document);
                return (
                  <tr key={l.id}>
                    <td>
                      {l.item.name} <small className="ipos-muted block">{l.item.code}</small>
                    </td>
                    <td>{tanggal(l.document.date, branch.timezone)}</td>
                    <td>
                      {to ? (
                        <Link href={to} className="ipos-link">
                          {l.document.number}
                        </Link>
                      ) : (
                        l.document.number
                      )}
                    </td>
                    <td>{l.document.customer?.name ?? "Umum"}</td>
                    <td>{l.document.sales.map((s) => s.salesperson.name).join(", ") || "-"}</td>
                    <td className="num">
                      {Number(l.qty).toLocaleString("id-ID", { maximumFractionDigits: 4 })} {l.itemUnit.unit.name}
                    </td>
                    <td className="num">{rp(l.price)}</td>
                    <td>
                      {[diskonBaris(l), l.document.discount && `nota ${l.document.discount}`]
                        .filter(Boolean)
                        .join(", ") || "-"}
                    </td>
                    <td className="num">{rp(l.total.div(l.qty))}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      <p className="ipos-muted">
        Harga bersih = harga per satuan setelah diskon baris, sebelum diskon nota dan pajak. Draf dan penjualan yang
        dibatalkan tidak dihitung.
      </p>
      <Pager current={info.current} pages={info.pages} total={total} link={link} />
    </section>
  );
}

export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <AppShell
      active="/penjualan/harga"
      title="History Harga Jual"
      description="Harga tiap barang dari faktur penjualan dan nota kasir cabang ini."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
