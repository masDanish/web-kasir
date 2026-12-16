// Isi halaman daftar, formulir, dan rincian yang sama untuk saldo awal hutang dan piutang.
import Link from "next/link";
import { DetailLink, EmptyRow, Fact, Info, SearchForm } from "@/components/list-parts";
import { Pager } from "@/components/pager";
import { rp, tanggal, waktu } from "@/lib/core/format";
import { notFound } from "next/navigation";
import { ArrowLeft, NotebookPen, Wallet } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { Field, inputClass } from "@/components/field";
import { AddLink } from "@/components/page-intro";
import type { Prisma } from "@/generated/prisma/client";
import { can, requirePermission } from "@/lib/core/auth";
import { localDate } from "@/lib/core/dates";
import { OPENING_DEBT } from "@/lib/accounting/opening-balance";
import { pageInfo, readParams } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";
import { livePayments, payableFrom, payableSelect } from "@/lib/purchase/purchase-invoice";
import type { Side } from "@/lib/accounting/settlement";
import { DocStatus } from "../keuangan/parts";
import type { ListSP, Params } from "../keuangan/settlements";
import { SETTLE } from "../keuangan/sides";
import { pageId } from "../pembelian/editor-data";
import { DebtForm } from "./debt-form";
import { batalFakturLama } from "./opening-actions";

const direction = (side: Side) => (side === "hutang" ? "OUT" : "IN");

export async function DebtList({ side, searchParams }: { side: Side; searchParams: ListSP }) {
  const s = OPENING_DEBT[side];
  const path = `/saldo-awal/${side}`;
  const { user, branch } = await requirePermission(`saldo${side}.view`);
  const { q, page } = readParams(await searchParams);
  const like = { contains: q, mode: "insensitive" as const };
  const where: Prisma.DocumentWhereInput = {
    branchId: branch.id,
    type: s.type,
    ...(q
      ? {
          OR: [
            { number: like },
            { externalNo: like },
            side === "hutang" ? { supplier: { name: like } } : { customer: { name: like } },
          ],
        }
      : {}),
  };
  const total = await prisma.document.count({ where });
  const info = await pageInfo(total, page);
  const rows = await prisma.document.findMany({
    where,
    orderBy: { id: "desc" },
    skip: info.skip,
    take: info.take,
    select: {
      ...payableSelect,
      id: true,
      number: true,
      externalNo: true,
      date: true,
      dueDate: true,
      supplier: { select: { name: true } },
      customer: { select: { name: true } },
    },
  });
  return (
    <section className="ipos-card ipos-card-body flex flex-col gap-4">
      <div className="ipos-table-toolbar">
        <SearchForm
          q={q}
          placeholder={`Nomor, faktur lama, atau ${s.party.toLowerCase()}`}
          label="Cari saldo awal"
          resetHref={q ? path : undefined}
        />
        <div className="ipos-table-toolbar-end">
          <span className="ipos-table-count">{total.toLocaleString("id-ID")} faktur lama</span>
          {can(user.role.permissions, `saldo${side}.create`) && (
            <AddLink href={`${path}/baru`} label="Tambah faktur lama" />
          )}
        </div>
      </div>
      <div className="ipos-table-wrap ipos-table-scroll">
        <table className="ipos-table" aria-label={s.label}>
          <thead>
            <tr>
              <th>Nomor</th>
              <th>Faktur lama</th>
              <th>{s.party}</th>
              <th>Tanggal</th>
              <th>Jatuh tempo</th>
              <th className="text-right">Saldo awal (Rp)</th>
              <th className="text-right">Sisa (Rp)</th>
              <th>Status</th>
              <th>Aksi</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <EmptyRow span={9} filtered={!!q}>
                {q ? "Tidak ada faktur lama yang cocok." : "Belum ada faktur lama."}
              </EmptyRow>
            ) : (
              rows.map((d) => (
                <tr key={d.id}>
                  <td>{d.number}</td>
                  <td>{d.externalNo}</td>
                  <td>{(d.supplier ?? d.customer)?.name}</td>
                  <td>{tanggal(d.date, branch.timezone)}</td>
                  <td>{d.dueDate ? tanggal(d.dueDate, branch.timezone) : "-"}</td>
                  <td className="num">{rp(d.total)}</td>
                  <td className="num">{rp(payableFrom(d, direction(side)).balance)}</td>
                  <td>
                    <DocStatus ok={d.status === "POSTED"} />
                  </td>
                  <td>
                    <DetailLink href={`${path}/${d.id}`} name={d.number} />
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
        total={total}
        link={(p) => `${path}?${new URLSearchParams({ ...(q && { q }), page: String(p) })}`}
      />
    </section>
  );
}

export type NewSP = Promise<{ pihak?: string | string[] }>;

/** ?pihak=<id>: supplier atau pelanggan yang sudah dipilih dari daftarnya. */
export async function DebtNew({ side, searchParams }: { side: Side; searchParams: NewSP }) {
  const { branch } = await requirePermission(`saldo${side}.create`);
  const id = Number((await searchParams).pihak ?? 0);
  const find = { where: { id, active: true }, select: { id: true, name: true } };
  const party =
    Number.isInteger(id) && id > 0 && id < 2 ** 31
      ? await (side === "hutang" ? prisma.supplier.findFirst(find) : prisma.customer.findFirst(find))
      : null;
  return (
    <div className="flex flex-col gap-5">
      <Link href={`/saldo-awal/${side}`} className="ipos-back-link">
        <ArrowLeft size={15} /> Kembali ke daftar
      </Link>
      <DebtForm
        key={party?.id}
        side={side}
        label={OPENING_DEBT[side].party}
        today={localDate(new Date(), branch.timezone)}
        initial={party}
      />
    </div>
  );
}

export async function DebtDetail({ side, params }: { side: Side; params: Params }) {
  const s = OPENING_DEBT[side];
  const t = SETTLE[side];
  const { user, branch } = await requirePermission(`saldo${side}.view`);
  const id = pageId((await params).id);
  if (id === null) notFound();
  const who = { select: { username: true } } as const;
  const d = await prisma.document.findFirst({
    where: { id, branchId: branch.id, type: s.type },
    select: {
      ...payableSelect,
      id: true,
      number: true,
      externalNo: true,
      date: true,
      dueDate: true,
      note: true,
      voidedAt: true,
      voidReason: true,
      voidedBy: who,
      user: who,
      supplier: { select: { name: true } },
      customer: { select: { name: true } },
    },
  });
  if (!d) notFound();
  const allow = (x: string) => can(user.role.permissions, x);
  const due = payableFrom(d, direction(side));
  const payments = await livePayments(prisma, d.id);
  const journal = allow("jurnal.view")
    ? await prisma.journal.findUnique({
        where: { refType_refNo: { refType: s.refType, refNo: d.number } },
        select: { id: true },
      })
    : null;
  return (
    <div className="flex flex-col gap-5">
      <Link href={`/saldo-awal/${side}`} className="ipos-back-link">
        <ArrowLeft size={15} /> Kembali ke daftar
      </Link>
      <section className="ipos-card">
        <div className="ipos-card-title flex flex-wrap items-center gap-3">
          Faktur lama {d.externalNo} <DocStatus ok={d.status === "POSTED"} />
        </div>
        <div className="ipos-card-body flex flex-col gap-4">
          {d.status === "VOID" && (
            <p className="ipos-error">
              Dibatalkan {d.voidedAt && waktu(d.voidedAt, branch.timezone)} oleh {d.voidedBy?.username ?? "-"}. Alasan:{" "}
              {d.voidReason}
            </p>
          )}
          <Info>
            <Fact label="Nomor">{d.number}</Fact>
            <Fact label={s.party}>{(d.supplier ?? d.customer)?.name}</Fact>
            <Fact label="Tanggal">{tanggal(d.date, branch.timezone)}</Fact>
            <Fact label="Jatuh tempo">{d.dueDate ? tanggal(d.dueDate, branch.timezone) : "-"}</Fact>
            <Fact label="Dicatat oleh">{d.user.username}</Fact>
            {d.note && <Fact label="Catatan">{d.note}</Fact>}
          </Info>
          <Info>
            <Fact label="Saldo awal">{rp(due.total)}</Fact>
            <Fact label={t.paid}>{rp(due.paid)}</Fact>
            <Fact label="Potongan">{rp(due.discount)}</Fact>
            <Fact label="Sisa" strong>
              {rp(due.balance)}
            </Fact>
          </Info>
          <div className="ipos-doc-actions">
            {due.balance.gt(0) && allow(`${t.menu}.create`) && (
              <Link href={`${t.path}/baru?faktur=${d.id}`} className="ipos-btn">
                <Wallet size={14} /> {side === "hutang" ? "Bayar hutang" : "Terima pembayaran"}
              </Link>
            )}
            {journal && (
              <Link href={`/jurnal/${journal.id}`} className="ipos-btn">
                <NotebookPen size={14} /> Lihat jurnal
              </Link>
            )}
          </div>
        </div>
      </section>
      {d.status === "POSTED" && allow(`saldo${side}.delete`) && (
        <section className="ipos-card max-w-3xl">
          <div className="ipos-card-title">Batalkan saldo awal</div>
          <div className="ipos-card-body flex flex-col gap-4">
            {payments.length > 0 ? (
              <p>Faktur lama ini sudah dibayar. Batalkan pembayarannya lebih dulu.</p>
            ) : (
              <ActionForm action={batalFakturLama} label="Batalkan saldo awal">
                <input type="hidden" name="id" value={d.id} />
                <input type="hidden" name="side" value={side} />
                <Field label="Alasan pembatalan *">
                  <input
                    name="reason"
                    required
                    minLength={3}
                    maxLength={200}
                    autoComplete="off"
                    className={inputClass}
                  />
                </Field>
              </ActionForm>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
