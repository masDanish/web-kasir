// Status Lunas BG/Cek yang sama untuk hutang dan piutang: daftar, tanda cair, dan cetakannya (?cetak=1).
import Link from "next/link";
import { Printer } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { inputClass } from "@/components/field";
import { EmptyRow, SearchForm } from "@/components/list-parts";
import { Pager } from "@/components/pager";
import { PrintButton } from "@/components/print-button";
import { reportCss } from "@/components/report";
import { StatusBadge } from "@/components/status-badge";
import { Prisma } from "@/generated/prisma/client";
import type { Side } from "@/lib/accounting/settlement";
import { can, requirePermission } from "@/lib/core/auth";
import { localDate } from "@/lib/core/dates";
import { rp, tanggal, waktu } from "@/lib/core/format";
import { first, pageInfo, readParams } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";
import { readCompany } from "@/lib/pos/receipt";
import { cairkanGiro } from "./actions";
import { SETTLE } from "./sides";

type Raw = string | string[] | undefined;
export type GiroSP = Promise<{ q?: Raw; page?: Raw; status?: Raw; cetak?: Raw }>;
const PRINT_LIMIT = 5000;
const STATUS: Record<string, { label: string; where: Prisma.PaymentWhereInput }> = {
  belum: { label: "Belum cair", where: { clearedAt: null, reversedBy: null } },
  cair: { label: "Sudah cair", where: { clearedAt: { not: null }, reversedBy: null } },
  batal: { label: "Dibatalkan", where: { reversedBy: { isNot: null } } },
};

/** Tanggal cair dan tombolnya, dipakai di daftar dan di rincian pembayaran. */
export function ClearForm({ id, side, min, today }: { id: number; side: Side; min: string; today: string }) {
  return (
    <ActionForm action={cairkanGiro} label="Tandai cair">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="side" value={side} />
      <input
        type="date"
        name="date"
        required
        defaultValue={today}
        min={min}
        max={today}
        aria-label="Tanggal cair"
        className={inputClass}
      />
    </ActionForm>
  );
}

export async function GiroList({ side, searchParams }: { side: Side; searchParams: GiroSP }) {
  const t = SETTLE[side];
  const { user, branch } = await requirePermission(`${t.menu}.view`);
  const sp = await searchParams;
  const { q, page } = readParams(sp);
  const print = first(sp.cetak) === "1";
  const status = Object.hasOwn(STATUS, first(sp.status)) ? first(sp.status) : "";
  const like = { contains: q, mode: "insensitive" as const };
  const where: Prisma.PaymentWhereInput = {
    branchId: branch.id,
    method: "GIRO",
    reversesId: null,
    direction: side === "hutang" ? "OUT" : "IN",
    AND: [
      status ? STATUS[status].where : {},
      q
        ? {
            OR: [
              { number: like },
              { reference: like },
              side === "hutang"
                ? { supplier: { OR: [{ name: like }, { code: like }] } }
                : { customer: { OR: [{ name: like }, { code: like }] } },
            ],
          }
        : {},
    ],
  };
  const sum = await prisma.payment.aggregate({ where, _count: true, _sum: { amount: true } });
  const total = sum._count;
  const info = print ? { current: 1, pages: 1, skip: 0, take: PRINT_LIMIT } : await pageInfo(total, page);
  const rows = await prisma.payment.findMany({
    where,
    orderBy: [{ date: "desc" }, { id: "desc" }],
    skip: info.skip,
    take: info.take,
    include: {
      supplier: { select: { name: true } },
      customer: { select: { name: true } },
      bank: { select: { name: true } },
      reversedBy: { select: { id: true } },
    },
  });
  const path = side === "hutang" ? "/pembelian/giro" : "/penjualan/giro";
  const link = (extra: Record<string, string>) =>
    `${path}?${new URLSearchParams({ ...(q && { q }), ...(status && { status }), ...extra })}`;
  const today = localDate(new Date(), branch.timezone);
  const canClear = !print && can(user.role.permissions, `${t.menu}.update`);
  const span = canClear ? 9 : 8;
  const table = (
    <table className={print ? "report-table" : "ipos-table"} aria-label="BG dan cek">
      <thead>
        <tr>
          <th>Nomor pembayaran</th>
          <th>Tanggal</th>
          <th>{t.party}</th>
          <th>Nomor BG/Cek</th>
          <th>Bank</th>
          <th className={print ? "num" : "text-right"}>Jumlah (Rp)</th>
          <th>Status</th>
          <th>Tanggal cair</th>
          {canClear && <th>Aksi</th>}
        </tr>
      </thead>
      <tbody>
        {rows.length === 0 ? (
          <EmptyRow span={span} filtered={!!(q || status)}>
            {q || status ? "Tidak ada BG atau cek yang cocok." : "Belum ada pembayaran dengan BG atau cek."}
          </EmptyRow>
        ) : (
          rows.map((p) => (
            <tr key={p.id}>
              <td>
                {print ? (
                  p.number
                ) : (
                  <Link href={`${t.path}/${p.id}`} className="ipos-link">
                    {p.number}
                  </Link>
                )}
              </td>
              <td>{tanggal(p.date, branch.timezone)}</td>
              <td>{(p.supplier ?? p.customer)?.name}</td>
              <td>{p.reference}</td>
              <td>{p.bank?.name}</td>
              <td className="num">{rp(p.amount)}</td>
              <td>
                {print ? (
                  p.reversedBy ? (
                    "Dibatalkan"
                  ) : p.clearedAt ? (
                    "Cair"
                  ) : (
                    "Belum cair"
                  )
                ) : p.reversedBy ? (
                  <StatusBadge active tone="inactive" activeLabel="Dibatalkan" />
                ) : p.clearedAt ? (
                  <StatusBadge active activeLabel="Cair" />
                ) : (
                  <StatusBadge active tone="pending" activeLabel="Belum cair" />
                )}
              </td>
              <td>{p.clearedAt ? tanggal(p.clearedAt, branch.timezone) : "-"}</td>
              {canClear && (
                <td>
                  {!p.clearedAt && !p.reversedBy ? (
                    <ClearForm id={p.id} side={side} min={localDate(p.date, branch.timezone)} today={today} />
                  ) : (
                    "-"
                  )}
                </td>
              )}
            </tr>
          ))
        )}
      </tbody>
      {rows.length > 0 && (
        <tfoot>
          <tr>
            <td colSpan={5}>
              <b>Total</b>
            </td>
            <td className="num">
              <b>{rp(sum._sum.amount ?? new Prisma.Decimal(0))}</b>
            </td>
            <td colSpan={span - 6} />
          </tr>
        </tfoot>
      )}
    </table>
  );
  if (print) {
    const company = await readCompany(prisma, branch);
    return (
      <div className="report">
        <style>{`${reportCss}@media print { @page { size: A4 landscape; } }`}</style>
        <div className="no-print mb-4 flex items-center gap-3">
          <PrintButton />
          <Link href={link({})} className="ipos-link">
            Kembali ke daftar
          </Link>
        </div>
        <header className="report-head">
          <div className="text-lg font-bold">{company.name || "(Nama perusahaan belum diisi)"}</div>
          <h2 className="mt-2 text-xl font-bold">Status BG/Cek {side === "hutang" ? "Hutang" : "Piutang"}</h2>
          <div className="text-sm">
            Cabang: {branch.name} · Status: {status ? STATUS[status].label : "semua"}
            {q && ` · Pencarian: "${q}"`}
          </div>
          <div className="text-sm">
            Dicetak: {waktu(new Date(), branch.timezone)} oleh {user.username}
          </div>
        </header>
        {table}
        {total > PRINT_LIMIT && (
          <p className="mt-2 text-sm">
            Hanya {PRINT_LIMIT.toLocaleString("id-ID")} dari {total.toLocaleString("id-ID")} baris yang dicetak;
            persempit saringan.
          </p>
        )}
      </div>
    );
  }
  return (
    <section className="ipos-card ipos-card-body flex flex-col gap-4">
      <div className="ipos-table-toolbar">
        <SearchForm
          q={q}
          placeholder={`Nomor BG/cek, pembayaran, atau ${t.party.toLowerCase()}`}
          label="Cari BG atau cek"
          resetHref={q || status ? path : undefined}
        >
          <select
            key={status}
            name="status"
            defaultValue={status}
            aria-label="Status"
            className={inputClass}
            style={{ width: "auto" }}
          >
            <option value="">Semua status</option>
            {Object.entries(STATUS).map(([k, s]) => (
              <option key={k} value={k}>
                {s.label}
              </option>
            ))}
          </select>
        </SearchForm>
        <div className="ipos-table-toolbar-end">
          <span className="ipos-table-count">{total.toLocaleString("id-ID")} BG/cek</span>
          {total > 0 && (
            <Link href={link({ cetak: "1" })} className="ipos-btn">
              <Printer size={14} /> Cetak
            </Link>
          )}
        </div>
      </div>
      <div className="ipos-table-wrap ipos-table-scroll">{table}</div>
      <p className="ipos-muted">
        Sisa {t.debt} di faktur sudah berkurang sejak pembayaran dicatat. Jurnal dan laporan {t.debt} baru berubah pada
        tanggal cair.
      </p>
      <Pager current={info.current} pages={info.pages} total={total} link={(p) => link({ page: String(p) })} />
    </section>
  );
}
