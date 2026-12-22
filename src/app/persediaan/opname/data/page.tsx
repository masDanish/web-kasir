import { Suspense } from "react";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { DetailLink, EmptyRow } from "@/components/list-parts";
import { Pager } from "@/components/pager";
import { Skeleton } from "@/components/skeleton";
import { StatusBadge } from "@/components/status-badge";
import { inputClass } from "@/components/field";
import { Prisma } from "@/generated/prisma/client";
import { can, requirePermission } from "@/lib/core/auth";
import { localDate, startOfLocalDay } from "@/lib/core/dates";
import { tanggal } from "@/lib/core/format";
import { first, pageInfo, readParams } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";
import { addDays } from "@/lib/stock/stock-card";
import { OPNAME } from "../../kinds";
import { batalOpname } from "../actions";

type Raw = string | string[] | undefined;
type SP = Promise<{ q?: Raw; page?: Raw; dari?: Raw; sampai?: Raw; gudang?: Raw }>;
const PATH = "/persediaan/opname/data";
const angka = (v: Prisma.Decimal) => Number(v).toLocaleString("id-ID", { maximumFractionDigits: 4 });

/**
 * Data Opname seperti "Opname Item List" di iPOS: satu baris satu barang yang dihitung, disaring rentang tanggal dan kata
 * kunci. Hapus Opname membatalkan opname barang itu (stok dan jurnal dibalik); opname lembar berisi banyak barang
 * dibatalkan dari lembarnya karena satu lembar satu jurnal.
 */
async function Isi({ searchParams }: { searchParams: SP }) {
  const { user, branch } = await requirePermission("opname.view");
  const sp = await searchParams;
  const { q, page } = readParams(sp);
  const tz = branch.timezone;
  const today = localDate(new Date(), tz);
  // seperti iPOS: bawaannya hari ini sampai hari ini
  const asked = { dari: first(sp.dari) || today, sampai: first(sp.sampai) || today };
  const valid =
    startOfLocalDay(asked.dari, tz) !== null &&
    startOfLocalDay(asked.sampai, tz) !== null &&
    asked.dari <= asked.sampai;
  const { dari, sampai } = valid ? asked : { dari: today, sampai: today };
  const from = startOfLocalDay(dari, tz)!;
  const to = startOfLocalDay(addDays(sampai, 1) ?? sampai, tz)!;
  const warehouses = await prisma.warehouse.findMany({
    where: { branchId: branch.id, isTransit: false },
    select: { id: true, name: true },
    orderBy: { id: "asc" },
  });
  const rawWarehouse = first(sp.gudang);
  const warehouseId = warehouses.find((w) => String(w.id) === rawWarehouse)?.id ?? null;
  const like = { contains: q, mode: "insensitive" as const };
  const where: Prisma.StockDocumentLineWhereInput = {
    countedAt: { not: null },
    stockDocument: {
      type: "OPNAME",
      branchId: branch.id,
      status: { not: "DRAFT" },
      date: { gte: from, lt: to },
      ...(warehouseId && { toWarehouseId: warehouseId }),
    },
    ...(q && {
      OR: [{ item: { OR: [{ code: like }, { name: like }] } }, { stockDocument: { number: like } }],
    }),
  };
  const total = await prisma.stockDocumentLine.count({ where });
  const info = await pageInfo(total, page);
  const rows = await prisma.stockDocumentLine.findMany({
    where,
    include: {
      item: { select: { code: true, name: true } },
      itemUnit: { include: { unit: true } },
      stockDocument: {
        select: {
          id: true,
          number: true,
          date: true,
          status: true,
          toWarehouse: { select: { name: true } },
          _count: { select: { lines: true } },
        },
      },
    },
    orderBy: [{ stockDocument: { date: "desc" } }, { id: "desc" }],
    skip: info.skip,
    take: info.take,
  });
  const canDelete = can(user.role.permissions, "opname.delete");
  const params = { ...(q && { q }), dari, sampai, ...(warehouseId && { gudang: String(warehouseId) }) };
  const link = (p: number) => `${PATH}?${new URLSearchParams({ ...params, page: String(p) })}`;
  return (
    <section className="ipos-card ipos-card-body flex flex-col gap-4">
      <form className="flex flex-wrap items-end gap-3" role="search">
        <label className="ipos-field">
          <span>Tanggal</span>
          <input name="dari" type="date" defaultValue={dari} className={inputClass} />
        </label>
        <label className="ipos-field">
          <span>s/d</span>
          <input name="sampai" type="date" defaultValue={sampai} className={inputClass} />
        </label>
        {warehouses.length > 1 && (
          <label className="ipos-field">
            <span>Gudang</span>
            <select name="gudang" defaultValue={warehouseId ?? ""} className={inputClass}>
              <option value="">Semua gudang</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="ipos-field">
          <span>Kata kunci</span>
          <input
            name="q"
            defaultValue={q}
            maxLength={100}
            placeholder="Kode, nama barang, atau nomor"
            className={inputClass}
          />
        </label>
        <button type="submit" className="ipos-btn ipos-btn-primary">
          Tampilkan
        </button>
        <Link href={PATH} className="ipos-btn">
          Hari ini
        </Link>
      </form>
      {!valid && <p className="ipos-danger-text">Rentang tanggal tidak sah, jadi yang tampil hari ini.</p>}
      <div className="ipos-table-wrap ipos-table-scroll">
        <table className="ipos-table" aria-label="Data opname">
          <thead>
            <tr>
              <th>Tanggal</th>
              <th>Item</th>
              <th>Gudang</th>
              <th className="text-right">Buku</th>
              <th className="text-right">Fisik</th>
              <th className="text-right">Selisih</th>
              <th>Status</th>
              <th>Aksi</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <EmptyRow span={8}>Tidak ada opname pada rentang ini.</EmptyRow>
            ) : (
              rows.map((l) => {
                const d = l.stockDocument;
                const counted = l.qty.mul(l.conversion);
                const diff = counted.sub(l.systemQty ?? 0);
                return (
                  <tr key={l.id}>
                    <td>
                      {tanggal(d.date, tz)}
                      <small className="ipos-muted block">{d.number}</small>
                    </td>
                    <td>
                      {l.item.name}
                      <small className="ipos-muted block">{l.item.code}</small>
                    </td>
                    <td>{d.toWarehouse?.name ?? "-"}</td>
                    <td className="num">{angka(l.systemQty ?? new Prisma.Decimal(0))}</td>
                    <td className="num">
                      {angka(counted)}
                      {!l.conversion.eq(1) && (
                        <small className="ipos-muted block">
                          {angka(l.qty)} {l.itemUnit.unit.name}
                        </small>
                      )}
                    </td>
                    <td className={`num ${diff.isNegative() ? "ipos-danger-text" : ""}`}>
                      {diff.gt(0) ? "+" : ""}
                      {angka(diff)}
                    </td>
                    <td>
                      <StatusBadge active={d.status === "POSTED"} activeLabel="Terposting" inactiveLabel="Dibatalkan" />
                    </td>
                    <td>
                      <div className="flex items-center gap-2">
                        <DetailLink href={`${OPNAME.path}/${d.id}`} />
                        {canDelete && d.status === "POSTED" && d._count.lines === 1 && (
                          <ActionForm
                            action={batalOpname}
                            label="Hapus"
                            iconOnly
                            itemKind="Opname"
                            itemName={`${l.item.code} (${d.number})`}
                            confirmMessage="Stok dan jurnal opname barang ini dibalik. Dokumennya tetap tercatat sebagai dibatalkan."
                          >
                            <input type="hidden" name="id" value={d.id} />
                            <input type="hidden" name="reason" value="Hapus opname dari Data Opname" />
                          </ActionForm>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      <p className="ipos-muted">
        Buku, fisik, dan selisih dalam satuan dasar. Opname lembar berisi banyak barang dibatalkan dari rincian
        lembarnya.
      </p>
      <Pager current={info.current} pages={info.pages} total={total} link={link} />
    </section>
  );
}

export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <AppShell
      active={OPNAME.path}
      title="Data Opname"
      description="Barang yang sudah diopname per tanggal. Hapus membatalkan opname barang itu."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
