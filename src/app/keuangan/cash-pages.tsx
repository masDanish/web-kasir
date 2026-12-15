// Isi halaman daftar, formulir, dan rincian yang sama untuk kas masuk, kas keluar, dan transfer kas.
import Link from "next/link";
import { DetailLink, EmptyRow, Fact, Info, SearchForm } from "@/components/list-parts";
import { Pager } from "@/components/pager";
import { rp, tanggal, waktu } from "@/lib/core/format";
import { notFound } from "next/navigation";
import { ArrowLeft, NotebookPen, Printer } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { Field, inputClass } from "@/components/field";
import { AddLink } from "@/components/page-intro";
import type { CashType, Prisma } from "@/generated/prisma/client";
import { can, requirePermission } from "@/lib/core/auth";
import { CASH, cashBalances, MAX_CASH_LINES } from "@/lib/accounting/cash";
import { controlAccounts } from "@/lib/accounting/finance";
import { localDate } from "@/lib/core/dates";
import { pageInfo, readParams } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";
import { pageId } from "../pembelian/editor-data";
import { batalKas } from "./cash-actions";
import { CashForm } from "./cash-form";
import { CASH_PAGE } from "./cash-kinds";
import { DocStatus } from "./parts";
import type { ListSP, Params } from "./settlements";

const account = { select: { code: true, name: true } } as const;

export async function CashList({ type, searchParams }: { type: CashType; searchParams: ListSP }) {
  const k = CASH_PAGE[type];
  const { user, branch } = await requirePermission(`${k.menu}.view`);
  const { q, page } = readParams(await searchParams);
  const like = { contains: q, mode: "insensitive" as const };
  const where: Prisma.CashTransactionWhereInput = {
    branchId: branch.id,
    type,
    ...(q
      ? {
          OR: [
            { number: like },
            { note: like },
            { account: { name: like } },
            { lines: { some: { account: { OR: [{ code: like }, { name: like }] } } } },
          ],
        }
      : {}),
  };
  const total = await prisma.cashTransaction.count({ where });
  const info = await pageInfo(total, page);
  const rows = await prisma.cashTransaction.findMany({
    where,
    orderBy: { id: "desc" },
    skip: info.skip,
    take: info.take,
    include: { account, lines: { include: { account }, orderBy: { id: "asc" } } },
  });
  const balances = await cashBalances(prisma, branch.id);
  return (
    <div className="flex flex-col gap-5">
      <section className="ipos-card">
        <div className="ipos-card-title">Saldo kas dan bank cabang ini</div>
        <div className="ipos-card-body">
          {balances.length === 0 ? (
            <p className="ipos-muted">Belum ada akun kas atau bank.</p>
          ) : (
            <Info>
              {balances.map((b) => (
                <Fact key={b.id} label={b.name}>
                  <span className={b.balance.isNegative() ? "ipos-danger-text" : undefined}>{rp(b.balance)}</span>
                </Fact>
              ))}
            </Info>
          )}
        </div>
      </section>
      <section className="ipos-card ipos-card-body flex flex-col gap-4">
        <div className="ipos-table-toolbar">
          <SearchForm
            q={q}
            placeholder="Nomor, akun, atau keterangan"
            label={`Cari ${k.title.toLowerCase()}`}
            resetHref={q ? k.path : undefined}
          />
          <div className="ipos-table-toolbar-end">
            <span className="ipos-table-count">{total.toLocaleString("id-ID")} transaksi</span>
            {can(user.role.permissions, `${k.menu}.create`) && <AddLink href={`${k.path}/baru`} label={k.add} />}
          </div>
        </div>
        <div className="ipos-table-wrap ipos-table-scroll">
          <table className="ipos-table" aria-label={k.title}>
            <thead>
              <tr>
                <th>Nomor</th>
                <th>Tanggal</th>
                <th>{k.main}</th>
                <th>{k.other}</th>
                <th>Keterangan</th>
                <th className="text-right">Jumlah (Rp)</th>
                <th>Status</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <EmptyRow span={8} filtered={!!q}>
                  {q ? "Tidak ada transaksi yang cocok." : "Belum ada transaksi."}
                </EmptyRow>
              ) : (
                rows.map((r) => (
                  <tr key={r.id}>
                    <td>{r.number}</td>
                    <td>{tanggal(r.date, branch.timezone)}</td>
                    <td>{r.account.name}</td>
                    <td>
                      {r.lines[0].account.name}
                      {r.lines.length > 1 && ` dan ${r.lines.length - 1} lainnya`}
                    </td>
                    <td>{r.note ?? "-"}</td>
                    <td className="num">{rp(r.total)}</td>
                    <td>
                      <DocStatus ok={r.status === "POSTED"} />
                    </td>
                    <td>
                      <DetailLink href={`${k.path}/${r.id}`} name={r.number} />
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
          link={(p) => `${k.path}?${new URLSearchParams({ ...(q && { q }), page: String(p) })}`}
        />
      </section>
    </div>
  );
}

export async function CashNew({ type }: { type: CashType }) {
  const k = CASH_PAGE[type];
  const { branch } = await requirePermission(`${k.menu}.create`);
  const control = await controlAccounts(prisma, branch.id);
  const accounts =
    type === "TRANSFER"
      ? []
      : (
          await prisma.account.findMany({
            where: { active: true, isGroup: false, isCashBank: false },
            select: { id: true, code: true, name: true },
            orderBy: { code: "asc" },
          })
        ).filter((a) => !control.has(a.id));
  const cash = (await cashBalances(prisma, branch.id)).map((c) => ({ ...c, balance: c.balance.toFixed(2) }));
  return (
    <div className="flex flex-col gap-5">
      <Link href={k.path} className="ipos-back-link">
        <ArrowLeft size={15} /> Kembali ke daftar {k.title.toLowerCase()}
      </Link>
      <CashForm
        type={type}
        cash={cash}
        accounts={accounts}
        today={localDate(new Date(), branch.timezone)}
        maxRows={MAX_CASH_LINES}
      />
    </div>
  );
}

export async function CashDetail({ type, params }: { type: CashType; params: Params }) {
  const k = CASH_PAGE[type];
  const { user, branch } = await requirePermission(`${k.menu}.view`);
  const id = pageId((await params).id);
  if (id === null) notFound();
  const who = { select: { username: true } } as const;
  const d = await prisma.cashTransaction.findFirst({
    where: { id, type, branchId: branch.id },
    include: { account, user: who, voidedBy: who, lines: { include: { account }, orderBy: { id: "asc" } } },
  });
  if (!d) notFound();
  const allow = (x: string) => can(user.role.permissions, x);
  const journal = allow("jurnal.view")
    ? await prisma.journal.findUnique({
        where: { refType_refNo: { refType: CASH[type].refType, refNo: d.number } },
        select: { id: true },
      })
    : null;
  return (
    <div className="flex flex-col gap-5">
      <Link href={k.path} className="ipos-back-link">
        <ArrowLeft size={15} /> Kembali ke daftar {k.title.toLowerCase()}
      </Link>
      <section className="ipos-card">
        <div className="ipos-card-title flex flex-wrap items-center gap-3">
          {k.title} {d.number} <DocStatus ok={d.status === "POSTED"} />
        </div>
        <div className="ipos-card-body flex flex-col gap-4">
          {d.status === "VOID" && (
            <p className="ipos-error">
              Dibatalkan {d.voidedAt && waktu(d.voidedAt, branch.timezone)} oleh {d.voidedBy?.username ?? "-"}. Alasan:{" "}
              {d.voidReason}
            </p>
          )}
          <Info>
            <Fact label="Tanggal">{tanggal(d.date, branch.timezone)}</Fact>
            <Fact label={k.main}>
              {d.account.code} {d.account.name}
            </Fact>
            <Fact label="Dicatat oleh">{d.user.username}</Fact>
            {d.note && <Fact label="Keterangan">{d.note}</Fact>}
          </Info>
          <div className="ipos-table-wrap ipos-table-scroll">
            <table className="ipos-table" aria-label={k.other}>
              <thead>
                <tr>
                  <th>{k.other}</th>
                  <th className="text-right">Jumlah (Rp)</th>
                </tr>
              </thead>
              <tbody>
                {d.lines.map((l) => (
                  <tr key={l.id}>
                    <td>
                      {l.account.code} {l.account.name}
                    </td>
                    <td className="num">{rp(l.amount)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>
                    <b>Total</b>
                  </td>
                  <td className="num">
                    <b>{rp(d.total)}</b>
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
          <div className="ipos-doc-actions">
            <Link href={`${k.path}/${d.id}/cetak`} className="ipos-btn">
              <Printer size={14} /> Cetak bukti
            </Link>
            {journal && (
              <Link href={`/jurnal/${journal.id}`} className="ipos-btn">
                <NotebookPen size={14} /> Lihat jurnal
              </Link>
            )}
          </div>
        </div>
      </section>
      {d.status === "POSTED" && allow(`${k.menu}.delete`) && (
        <section className="ipos-card max-w-3xl">
          <div className="ipos-card-title">Batalkan {k.title.toLowerCase()}</div>
          <div className="ipos-card-body flex flex-col gap-4">
            <p>Jurnalnya dibalik bertanggal hari ini. Transaksinya tetap terlihat di daftar.</p>
            <ActionForm action={batalKas} label={`Batalkan ${k.title.toLowerCase()}`}>
              <input type="hidden" name="id" value={d.id} />
              <input type="hidden" name="type" value={type} />
              <Field label="Alasan pembatalan *">
                <input name="reason" required minLength={3} maxLength={200} autoComplete="off" className={inputClass} />
              </Field>
            </ActionForm>
          </div>
        </section>
      )}
    </div>
  );
}
