import Link from "next/link";
import { ScrollText, Search } from "lucide-react";
import { rp, tanggal } from "@/lib/core/format";
import { EmptyRow, Fact, Info } from "@/components/list-parts";
import { Skeleton } from "@/components/skeleton";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { PrintButton } from "@/components/print-button";
import { requirePermission } from "@/lib/core/auth";
import { baseUnitOf } from "@/lib/catalog/item";
import { localDate, startOfLocalDay } from "@/lib/core/dates";
import { prisma } from "@/lib/core/prisma";
import { searchItems } from "@/lib/catalog/item-search";
import { refLinks } from "@/lib/stock/ref-pages";
import { addDays, loadStockCard, refLabel } from "@/lib/stock/stock-card";

type Raw = string | string[] | undefined;
type SP = Promise<{ item?: Raw; wh?: Raw; from?: Raw; to?: Raw; unit?: Raw }>;
const one = (v: Raw) => ((Array.isArray(v) ? v[0] : v) ?? "").trim();
const num = (n: { toString(): string }) => Number(n.toString());
const qtyText = (n: number) => n.toLocaleString("id-ID", { maximumFractionDigits: 4 });

const css = `
@media print {
  .ipos-sidebar, .ipos-topbar, .ipos-footer, .ipos-page-heading, .no-print { display: none !important; }
  .ipos-shell { display: block !important; }
  .ipos-main, .ipos-content { margin: 0 !important; padding: 0 !important; }
  body { background: #fff !important; color: #000 !important; }
  @page { size: A4 landscape; margin: 12mm; }
}`;

async function resolveItem(raw: string) {
  const include = { units: { include: { unit: true } } } as const;
  const byBarcode = await prisma.itemUnit.findUnique({ where: { barcode: raw }, include: { item: { include } } });
  if (byBarcode) return { item: byBarcode.item, candidates: [] as { code: string; name: string }[] };
  const byCode = await prisma.item.findFirst({ where: { code: { equals: raw, mode: "insensitive" } }, include });
  if (byCode) return { item: byCode, candidates: [] };
  const hits = await searchItems(raw, { limit: 10 });
  if (hits.length === 1) {
    const item = await prisma.item.findUnique({ where: { id: hits[0].itemId }, include });
    return { item, candidates: [] };
  }
  return { item: null, candidates: hits.map((h) => ({ code: h.code, name: h.name })) };
}

async function Isi({ searchParams }: { searchParams: SP }) {
  const { branch, user } = await requirePermission("item.view");
  const sp = await searchParams;
  const q = one(sp.item);
  const today = localDate(new Date(), branch.timezone);
  const from = one(sp.from) || `${today.slice(0, 8)}01`;
  const to = one(sp.to) || today;
  const whId = Number(one(sp.wh)) || 0;
  const unitRowId = Number(one(sp.unit)) || 0;

  const warehouses = await prisma.warehouse.findMany({
    where: { branchId: branch.id },
    select: { id: true, code: true, name: true },
    orderBy: { code: "asc" },
  });
  const fromDate = startOfLocalDay(from, branch.timezone);
  const nextDay = addDays(to, 1);
  const toDate = nextDay ? startOfLocalDay(nextDay, branch.timezone) : null;

  const found = q ? await resolveItem(q) : null;
  const item = found?.item ?? null;
  const goods = item?.type === "GOODS";
  const card =
    item && goods && fromDate && toDate
      ? await loadStockCard({
          itemId: item.id,
          branchId: branch.id,
          warehouseId: warehouses.some((w) => w.id === whId) ? whId : null,
          from: fromDate,
          toExclusive: toDate,
        })
      : null;

  const links = await refLinks(branch.id, user.role.permissions, card?.rows ?? []);
  const units = item?.units ?? [];
  const base = item ? baseUnitOf(units) : null;
  const shownUnit = units.find((u) => u.id === unitRowId) ?? base;
  const conv = shownUnit ? num(shownUnit.conversion) : 1;
  const unitName = shownUnit?.unit.name ?? "";

  return (
    <div className="flex flex-col gap-5">
      <style>{css}</style>
      <section className="ipos-card no-print">
        <div className="ipos-card-body">
          <form method="get" action="/kartu-stok" className="flex flex-col gap-4" role="search">
            <div className="ipos-form-grid">
              <label className="ipos-field">
                Kode atau barcode item *
                <input name="item" defaultValue={q} autoComplete="off" />
              </label>
              <label className="ipos-field">
                Gudang
                <select name="wh" defaultValue={whId || ""}>
                  <option value="">(Semua gudang)</option>
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code} - {w.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="ipos-field">
                Dari tanggal
                <input name="from" type="date" defaultValue={from} />
              </label>
              <label className="ipos-field">
                Sampai tanggal
                <input name="to" type="date" defaultValue={to} />
              </label>
              {units.length > 1 && (
                <label className="ipos-field">
                  Tampilkan dalam satuan
                  <select name="unit" defaultValue={shownUnit?.id ?? ""}>
                    {units.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.unit.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button className="ipos-btn ipos-btn-primary">
                <Search size={14} /> Tampilkan
              </button>
              {card && <PrintButton />}
            </div>
          </form>
        </div>
      </section>

      {!q && (
        <div className="ipos-card ipos-card-body">
          <div className="ipos-empty">
            <ScrollText size={28} />
            <span className="ipos-empty-note">Isi kode atau barcode item, lalu tekan Tampilkan.</span>
          </div>
        </div>
      )}
      {q && !item && (
        <div className="ipos-card ipos-card-body flex flex-col gap-2">
          <p role="alert" className="ipos-error">
            Item &quot;{q}&quot; tidak ditemukan.
          </p>
          {found && found.candidates.length > 0 && (
            <div>
              Mungkin maksud Anda:{" "}
              {found.candidates.map((c) => (
                <Link
                  key={c.code}
                  className="ipos-link mr-3"
                  href={`/kartu-stok?${new URLSearchParams({ item: c.code, from, to })}`}
                >
                  {c.code} - {c.name}
                </Link>
              ))}
            </div>
          )}
        </div>
      )}
      {item && !goods && (
        <p role="alert" className="ipos-error ipos-card ipos-card-body">
          Item {item.code} bukan barang, tidak punya kartu stok.
        </p>
      )}
      {(!fromDate || !toDate) && q && (
        <p role="alert" className="ipos-error">
          Tanggal tidak valid.
        </p>
      )}

      {item && card && (
        <section className="ipos-card">
          <div className="ipos-card-title">
            {item.name} <small className="ipos-muted">{item.code}</small>
          </div>
          <div className="ipos-card-body flex flex-col gap-4">
            <Info>
              <Fact label="Cabang">{branch.name}</Fact>
              <Fact label="Gudang">{warehouses.find((w) => w.id === whId)?.name ?? "Semua gudang"}</Fact>
              <Fact label="Periode">
                {fromDate && tanggal(fromDate, branch.timezone)} s/d{" "}
                {toDate && tanggal(new Date(toDate.getTime() - 1), branch.timezone)}
              </Fact>
              <Fact label="Satuan">{unitName}</Fact>
            </Info>
            <p className="hidden print:block">Dicetak oleh {user.username}</p>
            <div className="ipos-table-wrap ipos-table-scroll">
              <table className="ipos-table" aria-label="Kartu stok">
                <thead>
                  <tr>
                    <th>Tanggal</th>
                    <th>Transaksi</th>
                    <th>Nomor</th>
                    <th>Gudang</th>
                    <th className="text-right">Masuk</th>
                    <th className="text-right">Keluar</th>
                    <th className="text-right">Saldo</th>
                    <th className="text-right">Biaya / {unitName}</th>
                    <th className="text-right">Nilai</th>
                    <th className="text-right">Saldo nilai</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td colSpan={6} className="text-left">
                      <b>Saldo awal periode</b>
                    </td>
                    <td className="num">
                      <b>{qtyText(num(card.opening.qty) / conv)}</b>
                    </td>
                    <td />
                    <td />
                    <td className="num">
                      <b>{rp(num(card.opening.value))}</b>
                    </td>
                  </tr>
                  {card.rows.length === 0 ? (
                    <EmptyRow span={10}>Tidak ada pergerakan pada periode ini.</EmptyRow>
                  ) : (
                    card.rows.map((r) => (
                      <tr key={r.id}>
                        <td>{tanggal(r.date, branch.timezone)}</td>
                        <td>{refLabel(r.refType)}</td>
                        <td>
                          {links.has(r.refNo ?? "") ? (
                            <Link href={links.get(r.refNo!)!} className="ipos-link" title="Buka transaksi">
                              {r.refNo}
                            </Link>
                          ) : (
                            r.refNo
                          )}
                        </td>
                        <td>{r.warehouseCode}</td>
                        <td className="num">{num(r.qtyIn) ? qtyText(num(r.qtyIn) / conv) : ""}</td>
                        <td className="num">{num(r.qtyOut) ? qtyText(num(r.qtyOut) / conv) : ""}</td>
                        <td className="num">{qtyText(num(r.balanceQty) / conv)}</td>
                        <td className="num">{rp(num(r.cost) * conv)}</td>
                        <td className="num">{rp(num(r.value))}</td>
                        <td className="num">{rp(num(r.balanceValue))}</td>
                      </tr>
                    ))
                  )}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={4}>
                      <b>Total periode</b>
                    </td>
                    <td className="num">
                      <b>{qtyText(card.rows.reduce((s, r) => s + num(r.qtyIn), 0) / conv)}</b>
                    </td>
                    <td className="num">
                      <b>{qtyText(card.rows.reduce((s, r) => s + num(r.qtyOut), 0) / conv)}</b>
                    </td>
                    <td className="num">
                      <b>{qtyText(num(card.closing.qty) / conv)}</b>
                    </td>
                    <td />
                    <td />
                    <td className="num">
                      <b>{rp(num(card.closing.value))}</b>
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
            {card.truncated && (
              <p role="alert" className="ipos-error">
                Hasil dibatasi 1.000 baris pertama; persempit periode.
              </p>
            )}
            <p className={card.consistent ? "ipos-success" : "ipos-error"}>
              {card.consistent
                ? `Saldo tersimpan sama dengan jumlah pergerakan (${qtyText(num(card.stored) / conv)} ${unitName}, seluruh waktu).`
                : `TIDAK SESUAI: saldo tersimpan ${qtyText(num(card.stored) / conv)} tetapi jumlah pergerakan ${qtyText(num(card.fromMovements) / conv)} ${unitName}. Laporkan ke admin.`}
            </p>
          </div>
        </section>
      )}
    </div>
  );
}

export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <AppShell
      active="/kartu-stok"
      title="Kartu Stok Barang"
      description="Riwayat masuk, keluar, dan saldo satu barang per gudang dan periode."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
