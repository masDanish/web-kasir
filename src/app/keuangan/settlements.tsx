// Isi halaman daftar, pembayaran baru, dan rincian yang sama untuk hutang dan piutang.
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { Field, inputClass } from "@/components/field";
import { AddLink } from "@/components/page-intro";
import { Prisma } from "@/generated/prisma/client";
import { can, requirePermission } from "@/lib/core/auth";
import { localDate } from "@/lib/core/dates";
import { first, pageInfo, readParams } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";
import { MAX_BILLS, openBills, settlementRef, type Side } from "@/lib/accounting/settlement";
import { METHOD_LABEL } from "@/lib/pos/shift";
import { rp, waktu } from "../kasir/shift/summary";
import { pageId } from "../pembelian/editor-data";
import { tanggal } from "../pembelian/pesanan/parts";
import { batalPelunasan } from "./actions";
import { DocStatus, Pager } from "./parts";
import { PartySelect } from "./party-select";
import { SettleForm } from "./settle-form";
import { SETTLE } from "./sides";

type Raw = string | string[] | undefined;
export type ListSP = Promise<{ q?: Raw; page?: Raw }>;
export type NewSP = Promise<{ pihak?: Raw; faktur?: Raw }>;
export type Params = Promise<{ id: string }>;
const zero = new Prisma.Decimal(0);

/** Pelunasan satu cabang; pembayaran saat faktur diposting dan pembalik pelunasan tidak ikut. */
const scope = (side: Side, branchId: number): Prisma.PaymentWhereInput => ({
  branchId,
  clientKey: { not: null },
  direction: side === "hutang" ? "OUT" : "IN",
  ...(side === "hutang" ? { supplierId: { not: null } } : { customerId: { not: null } }),
});

export async function SettlementList({ side, searchParams }: { side: Side; searchParams: ListSP }) {
  const t = SETTLE[side];
  const { user, branch } = await requirePermission(`${t.menu}.view`);
  const { q, page } = readParams(await searchParams);
  const like = { contains: q, mode: "insensitive" as const };
  const where: Prisma.PaymentWhereInput = {
    ...scope(side, branch.id),
    ...(q
      ? {
          OR: [
            { number: like },
            { reference: like },
            side === "hutang" ? { supplier: { name: like } } : { customer: { name: like } },
            { allocations: { some: { document: { OR: [{ number: like }, { externalNo: like }] } } } },
          ],
        }
      : {}),
  };
  const total = await prisma.payment.count({ where });
  const info = pageInfo(total, page);
  const rows = await prisma.payment.findMany({
    where,
    orderBy: { id: "desc" },
    skip: info.skip,
    take: info.take,
    include: {
      supplier: { select: { name: true } },
      customer: { select: { name: true } },
      bank: { select: { name: true } },
      allocations: { select: { discount: true } },
      reversedBy: { select: { id: true } },
    },
  });
  return (
    <section className="ipos-card ipos-card-body flex flex-col gap-4">
      <div className="ipos-table-toolbar">
        <form className="ipos-table-search" role="search">
          <input
            name="q"
            defaultValue={q}
            maxLength={100}
            placeholder={`Nomor, faktur, referensi, atau ${t.party.toLowerCase()}`}
            aria-label="Cari pembayaran"
          />
          <button type="submit" className="ipos-btn">
            Cari
          </button>
        </form>
        <div className="ipos-table-toolbar-end">
          <span className="ipos-table-count">{total.toLocaleString("id-ID")} pembayaran</span>
          {can(user.role.permissions, `${t.menu}.create`) && (
            <AddLink href={`${t.path}/baru`} label={side === "hutang" ? "Bayar hutang" : "Terima pembayaran"} />
          )}
        </div>
      </div>
      <div className="ipos-table-wrap ipos-table-scroll">
        <table className="ipos-table" aria-label={t.title}>
          <thead>
            <tr>
              <th>Nomor</th>
              <th>Tanggal</th>
              <th>{t.party}</th>
              <th>Cara bayar</th>
              <th className="text-right">Faktur</th>
              <th className="text-right">{t.paid} (Rp)</th>
              <th className="text-right">Potongan (Rp)</th>
              <th>Status</th>
              <th>Aksi</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={9}>{q ? "Tidak ada pembayaran yang cocok." : "Belum ada pembayaran."}</td>
              </tr>
            ) : (
              rows.map((p) => (
                <tr key={p.id}>
                  <td>{p.number}</td>
                  <td>{tanggal(p.date, branch.timezone)}</td>
                  <td>{(p.supplier ?? p.customer)?.name}</td>
                  <td>{[METHOD_LABEL[p.method], p.bank?.name].filter(Boolean).join(" ")}</td>
                  <td className="num">{p.allocations.length}</td>
                  <td className="num">{rp(p.amount)}</td>
                  <td className="num">{rp(p.allocations.reduce((s, a) => s.add(a.discount), zero))}</td>
                  <td>
                    <DocStatus ok={!p.reversedBy} />
                  </td>
                  <td>
                    <Link href={`${t.path}/${p.id}`} className="ipos-link" aria-label={`Rincian ${p.number}`}>
                      Rincian
                    </Link>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <Pager
        current={info.current}
        pages={info.pages}
        link={(p) => `${t.path}?${new URLSearchParams({ ...(q && { q }), page: String(p) })}`}
      />
    </section>
  );
}

export async function SettlementNew({ side, searchParams }: { side: Side; searchParams: NewSP }) {
  const t = SETTLE[side];
  const { branch } = await requirePermission(`${t.menu}.create`);
  const sp = await searchParams;
  const focus = pageId(first(sp.faktur));
  // dari rincian faktur: pihaknya mengikuti faktur
  const from = focus
    ? await prisma.document.findFirst({
        where: { id: focus, branchId: branch.id },
        select: { supplierId: true, customerId: true },
      })
    : null;
  const partyId = (side === "hutang" ? from?.supplierId : from?.customerId) ?? pageId(first(sp.pihak));
  const query = { where: { id: partyId ?? 0 }, select: { id: true, name: true } };
  const party = partyId
    ? await (side === "hutang" ? prisma.supplier.findUnique(query) : prisma.customer.findUnique(query))
    : null;
  const bills = party ? await openBills(prisma, side, { branchId: branch.id, partyId: party.id, take: MAX_BILLS }) : [];
  const banks = await prisma.bank.findMany({
    where: { active: true },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  const today = localDate(new Date(), branch.timezone);
  return (
    <div className="flex flex-col gap-5">
      <Link href={t.path} className="ipos-back-link">
        <ArrowLeft size={15} /> Kembali ke daftar pembayaran
      </Link>
      <section className="ipos-card">
        <div className="ipos-card-body max-w-md">
          <PartySelect kind={t.kind} label={t.party} current={party?.name ?? null} href={`${t.path}/baru`} />
        </div>
      </section>
      {!party ? (
        <p className="ipos-muted">Pilih {t.party.toLowerCase()} untuk melihat faktur yang belum lunas.</p>
      ) : bills.length === 0 ? (
        <section className="ipos-card ipos-card-body">
          <p>
            {party.name} tidak punya {t.debt} di cabang {branch.name}.
          </p>
        </section>
      ) : (
        <>
          {bills.length === MAX_BILLS && (
            <p className="ipos-muted">Hanya {MAX_BILLS} faktur dengan jatuh tempo terdekat yang ditampilkan.</p>
          )}
          <SettleForm
            key={`${party.id}-${focus}`}
            side={side}
            party={party}
            focus={focus}
            banks={banks}
            today={today}
            bills={bills.map((b) => ({
              id: b.id,
              number: b.externalNo ? `${b.externalNo} (${b.number})` : b.number,
              date: tanggal(b.date, branch.timezone),
              due: b.dueDate ? tanggal(b.dueDate, branch.timezone) : "-",
              late: !!b.dueDate && localDate(b.dueDate, branch.timezone) < today,
              total: b.total,
              balance: b.balance,
            }))}
          />
        </>
      )}
    </div>
  );
}

export async function SettlementDetail({ side, params }: { side: Side; params: Params }) {
  const t = SETTLE[side];
  const { user, branch } = await requirePermission(`${t.menu}.view`);
  const id = pageId((await params).id);
  if (id === null) notFound();
  const p = await prisma.payment.findFirst({
    where: { id, ...scope(side, branch.id) },
    include: {
      supplier: { select: { name: true } },
      customer: { select: { name: true } },
      bank: { select: { name: true } },
      user: { select: { username: true } },
      reversedBy: { include: { user: { select: { username: true } } } },
      allocations: {
        include: { document: { select: { id: true, number: true, externalNo: true, date: true } } },
        orderBy: { documentId: "asc" },
      },
    },
  });
  if (!p) notFound();
  const allow = (x: string) => can(user.role.permissions, x);
  const journal = allow("jurnal.view")
    ? await prisma.journal.findUnique({
        where: { refType_refNo: { refType: settlementRef(side), refNo: p.number } },
        select: { id: true },
      })
    : null;
  const discount = p.allocations.reduce((s, a) => s.add(a.discount), zero);
  return (
    <div className="flex flex-col gap-5">
      <Link href={t.path} className="ipos-back-link">
        <ArrowLeft size={15} /> Kembali ke daftar pembayaran
      </Link>
      <section className="ipos-card">
        <div className="ipos-card-title flex flex-wrap items-center gap-3">
          {t.title} {p.number} <DocStatus ok={!p.reversedBy} />
        </div>
        <div className="ipos-card-body flex flex-col gap-4">
          {p.reversedBy && (
            <p className="ipos-danger-text">
              Dibatalkan {waktu(p.reversedBy.date, branch.timezone)} oleh {p.reversedBy.user.username}. Alasan:{" "}
              {p.reversedBy.note}
            </p>
          )}
          <p>
            {t.party}: <b>{(p.supplier ?? p.customer)?.name}</b> · Tanggal: <b>{tanggal(p.date, branch.timezone)}</b> ·
            Cara bayar: <b>{[METHOD_LABEL[p.method], p.bank?.name].filter(Boolean).join(" ")}</b>
            {p.reference && (
              <>
                {" "}
                · Referensi: <b>{p.reference}</b>
              </>
            )}{" "}
            · Dicatat oleh: <b>{p.user.username}</b>
          </p>
          {p.note && <p>Catatan: {p.note}</p>}
          <div className="ipos-table-wrap ipos-table-scroll">
            <table className="ipos-table" aria-label="Faktur yang dibayar">
              <thead>
                <tr>
                  <th>Faktur</th>
                  <th>Tanggal faktur</th>
                  <th className="text-right">{t.paid} (Rp)</th>
                  <th className="text-right">Potongan (Rp)</th>
                </tr>
              </thead>
              <tbody>
                {p.allocations.map(({ document: d, amount, discount: cut }) => (
                  <tr key={d.id}>
                    <td>
                      {d.externalNo ? (
                        <>
                          {allow(`saldo${side}.view`) ? (
                            <Link href={`/saldo-awal/${side}/${d.id}`} className="ipos-link">
                              {d.externalNo}
                            </Link>
                          ) : (
                            d.externalNo
                          )}
                          <small className="ipos-muted block">Saldo awal {d.number}</small>
                        </>
                      ) : allow(t.invoiceMenu) ? (
                        <Link href={`${t.invoicePath}/${d.id}`} className="ipos-link">
                          {d.number}
                        </Link>
                      ) : (
                        d.number
                      )}
                    </td>
                    <td>{tanggal(d.date, branch.timezone)}</td>
                    <td className="num">{rp(amount)}</td>
                    <td className="num">{rp(cut)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={2}>
                    <b>Jumlah</b>
                  </td>
                  <td className="num">
                    <b>{rp(p.amount)}</b>
                  </td>
                  <td className="num">
                    <b>{rp(discount)}</b>
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
          {journal && (
            <p>
              <Link href={`/jurnal/${journal.id}`} className="ipos-link">
                Lihat jurnal
              </Link>
            </p>
          )}
        </div>
      </section>
      {!p.reversedBy && allow(`${t.menu}.delete`) && (
        <section className="ipos-card max-w-3xl">
          <div className="ipos-card-title">Batalkan pembayaran</div>
          <div className="ipos-card-body flex flex-col gap-4">
            <p>Sisa {t.debt} semua faktur di atas muncul lagi dan jurnal dibalik bertanggal hari ini.</p>
            <ActionForm action={batalPelunasan} label="Batalkan pembayaran">
              <input type="hidden" name="id" value={p.id} />
              <input type="hidden" name="side" value={side} />
              <Field label="Alasan pembatalan *">
                <input name="reason" required minLength={3} maxLength={200} autoComplete="off" className={inputClass} />
              </Field>
              <label className="flex items-center gap-2">
                <input type="checkbox" required />
                <span>
                  Uang <b>{rp(p.amount)}</b> sudah dikembalikan.
                </span>
              </label>
            </ActionForm>
          </div>
        </section>
      )}
    </div>
  );
}
