import Link from "next/link";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import type { Prisma } from "@/generated/prisma/client";
import { can, requirePermission } from "@/lib/core/auth";
import { startOfLocalDay } from "@/lib/core/dates";
import { first, pageInfo, readParams } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";
import { addDays } from "@/lib/stock/stock-card";
import { rp } from "../../kasir/shift/summary";
import { tanggal } from "../../pembelian/pesanan/parts";

type Raw = string | string[] | undefined;
type SP = Promise<{ item?: Raw; pelanggan?: Raw; dari?: Raw; sampai?: Raw; page?: Raw }>;

async function Isi({ searchParams }: { searchParams: SP }) {
  const { user, branch } = await requirePermission("penjualan.view");
  const sp = await searchParams;
  const text = (v: Raw) => first(v).trim().slice(0, 100);
  const f = { item: text(sp.item), pelanggan: text(sp.pelanggan), dari: text(sp.dari), sampai: text(sp.sampai) };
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
    },
    ...(exact
      ? { itemId: exact.id }
      : f.item
        ? { item: { OR: [{ code: like(f.item) }, { name: like(f.item) }] } }
        : {}),
  };
  const total = await prisma.documentLine.count({ where });
  const info = pageInfo(total, page);
  const rows = await prisma.documentLine.findMany({
    where,
    orderBy: [{ document: { date: "desc" } }, { id: "desc" }],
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
            <span>Dari tanggal</span>
            <input name="dari" type="date" defaultValue={f.dari} />
          </label>
          <label className="ipos-field">
            <span>Sampai tanggal</span>
            <input name="sampai" type="date" defaultValue={f.sampai} />
          </label>
        </div>
        <div className="flex items-center gap-3">
          <button type="submit" className="ipos-btn ipos-btn-primary">
            Tampilkan
          </button>
          <Link href="/penjualan/harga" className="ipos-btn">
            Reset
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
              <th className="text-right">Jumlah</th>
              <th className="text-right">Harga (Rp)</th>
              <th>Diskon (%)</th>
              <th className="text-right">Harga bersih (Rp)</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={8}>Belum ada penjualan yang cocok.</td>
              </tr>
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
                    <td className="num">
                      {Number(l.qty).toLocaleString("id-ID", { maximumFractionDigits: 4 })} {l.itemUnit.unit.name}
                    </td>
                    <td className="num">{rp(l.price)}</td>
                    <td>
                      {[l.discount, l.document.discount && `nota ${l.document.discount}`].filter(Boolean).join(", ") ||
                        "-"}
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
      {info.pages > 1 && (
        <div className="flex items-center gap-3">
          <span>
            Halaman {info.current} dari {info.pages}
          </span>
          {info.current > 1 && (
            <Link className="ipos-link" href={link(info.current - 1)}>
              Sebelumnya
            </Link>
          )}
          {info.current < info.pages && (
            <Link className="ipos-link" href={link(info.current + 1)}>
              Berikutnya
            </Link>
          )}
        </div>
      )}
    </section>
  );
}

export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <AppShell
      active="/penjualan/harga"
      title="History Harga Jual"
      description="Harga tiap barang dari faktur penjualan dan nota kasir cabang ini, terbaru di atas."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
