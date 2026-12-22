// Isi halaman daftar, formulir, dan rincian yang sama untuk kas masuk, kas keluar, dan transfer kas.
import Link from "next/link";
import { DetailLink, EmptyRow, Fact, Info, SearchForm } from "@/components/list-parts";
import { Pager } from "@/components/pager";
import { rp, tanggal, waktu } from "@/lib/core/format";
import { notFound } from "next/navigation";
import { ArrowLeft, NotebookPen, Pencil, Printer } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { Field, inputClass } from "@/components/field";
import { AddLink } from "@/components/page-intro";
import type { CashType, Prisma } from "@/generated/prisma/client";
import { can, requirePermission } from "@/lib/core/auth";
import { CASH, cashBalances, MAX_CASH_LINES } from "@/lib/accounting/cash";
import { controlAccounts } from "@/lib/accounting/finance";
import { localDate } from "@/lib/core/dates";
import { first, pageInfo, readParams } from "@/lib/core/paging";
import { DocFilters } from "@/components/doc-filters";
import { readDocList, type Sort } from "@/lib/core/doc-list";
import { prisma } from "@/lib/core/prisma";
import { pageId } from "../pembelian/editor-data";
import { batalKas } from "./cash-actions";
import { CashForm } from "./cash-form";
import { CASH_PAGE } from "./cash-kinds";
import { DocStatus } from "./parts";
import type { ListSP, Params } from "./settlements";

const account = { select: { code: true, name: true } } as const;
const who = { select: { username: true } } as const;
const CASH_SORTS: Sort[] = ["tanggal", "tanggal-lama", "baru", "nomor", "besar"];

function cashOrder(sort: Sort): Prisma.CashTransactionOrderByWithRelationInput[] {
  switch (sort) {
    case "tanggal":
      return [{ date: "desc" }, { id: "desc" }];
    case "tanggal-lama":
      return [{ date: "asc" }, { id: "asc" }];
    case "nomor":
      return [{ number: "asc" }, { id: "asc" }];
    case "besar":
      return [{ total: "desc" }, { id: "desc" }];
    default:
      return [{ id: "desc" }];
  }
}

type Maker = {
  user: { username: string };
  revisedFrom: { user: { username: string }; revisedFrom: { user: { username: string } } | null } | null;
};
/** User Buat = pencatat pertama; transaksi hasil Edit menunjuk transaksi lama (cukup dua tingkat untuk daftar). */
const maker = (r: Maker) => (r.revisedFrom?.revisedFrom ?? r.revisedFrom ?? r).user.username;

export async function CashList({ type, searchParams }: { type: CashType; searchParams: ListSP }) {
  const k = CASH_PAGE[type];
  const { user, branch } = await requirePermission(`${k.menu}.view`);
  const sp = await searchParams;
  const { q, page } = readParams(sp);
  // seperti iPOS: bawaannya "Tampilkan Data selama 7 hari terakhir", urut berdasar tanggal
  const list = readDocList(sp, branch.timezone, new Date(), 7);
  const like = { contains: q, mode: "insensitive" as const };
  const where: Prisma.CashTransactionWhereInput = {
    branchId: branch.id,
    type,
    ...(list.since && { date: { gte: list.since } }),
    ...(q
      ? {
          OR: [
            { number: like },
            { note: like },
            { account: { name: like } },
            { lines: { some: { OR: [{ note: like }, { account: { OR: [{ code: like }, { name: like }] } }] } } },
            { user: { username: like } },
          ],
        }
      : {}),
  };
  const total = await prisma.cashTransaction.count({ where });
  const info = await pageInfo(total, page);
  const rows = await prisma.cashTransaction.findMany({
    where,
    orderBy: cashOrder(list.sort),
    skip: info.skip,
    take: info.take,
    include: {
      account,
      user: who,
      revisedFrom: { select: { user: who, revisedFrom: { select: { user: who } } } },
      lines: { include: { account }, orderBy: { id: "asc" } },
    },
  });
  const link = (p: number) => `${k.path}?${new URLSearchParams({ ...(q && { q }), ...list.params, page: String(p) })}`;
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
            resetHref={q || list.active ? k.path : undefined}
          >
            <DocFilters value={list} sorts={CASH_SORTS} />
          </SearchForm>
          <div className="ipos-table-toolbar-end">
            <span className="ipos-table-count">{total.toLocaleString("id-ID")} transaksi</span>
            {can(user.role.permissions, `${k.menu}.create`) && <AddLink href={`${k.path}/baru`} label={k.add} />}
          </div>
        </div>
        <div className="ipos-table-wrap ipos-table-scroll">
          <table className="ipos-table" aria-label={k.title}>
            <thead>
              <tr>
                <th>No Transaksi</th>
                <th>Tanggal</th>
                <th>{k.main}</th>
                <th>{k.other}</th>
                <th>Keterangan</th>
                <th className="text-right">Jumlah (Rp)</th>
                <th>User Buat</th>
                <th>User Ubah</th>
                <th>Status</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <EmptyRow span={10} filtered={!!q || list.active}>
                  {q || list.active ? "Tidak ada transaksi yang cocok." : "Belum ada transaksi selama 7 hari terakhir."}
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
                    <td>{maker(r)}</td>
                    <td>{r.revisedFrom ? r.user.username : "-"}</td>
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
        <Pager current={info.current} pages={info.pages} total={total} link={link} />
      </section>
    </div>
  );
}

/** Formulir baru; `?dari=<id>` = Edit transaksi itu (batalkan lalu catat ulang). */
export async function CashNew({
  type,
  searchParams,
}: {
  type: CashType;
  searchParams: Promise<{ dari?: string | string[] }>;
}) {
  const k = CASH_PAGE[type];
  const { user, branch } = await requirePermission(`${k.menu}.create`);
  const fromId = pageId(first((await searchParams).dari) || undefined);
  const source =
    fromId === null
      ? null
      : await prisma.cashTransaction.findFirst({
          where: { id: fromId, type, branchId: branch.id },
          include: { lines: { orderBy: { id: "asc" } } },
        });
  if (fromId !== null) {
    await requirePermission(`${k.menu}.delete`);
    if (!source) notFound();
    if (source.status !== "POSTED")
      return (
        <section className="ipos-card ipos-card-body">
          {source.number} sudah dibatalkan atau diubah, jadi tidak bisa diedit.{" "}
          <Link href={`${k.path}/${source.id}`} className="ipos-link">
            Kembali ke rinciannya
          </Link>
        </section>
      );
  }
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
        who={{ user: user.username, branch: branch.name }}
        revise={source ? { id: source.id, number: source.number } : undefined}
        initial={
          source
            ? {
                date: localDate(source.date, branch.timezone),
                accountId: source.accountId,
                note: source.note ?? "",
                lines: source.lines.map((l) => ({
                  accountId: l.accountId,
                  amount: l.amount.toFixed(2).replace(".", ","),
                  note: l.note ?? "",
                })),
              }
            : undefined
        }
      />
    </div>
  );
}

export async function CashDetail({ type, params }: { type: CashType; params: Params }) {
  const k = CASH_PAGE[type];
  const { user, branch } = await requirePermission(`${k.menu}.view`);
  const id = pageId((await params).id);
  if (id === null) notFound();
  const d = await prisma.cashTransaction.findFirst({
    where: { id, type, branchId: branch.id },
    include: {
      account,
      user: who,
      voidedBy: who,
      revisedFrom: { select: { id: true, number: true } },
      revisedBy: { select: { id: true, number: true } },
      lines: { include: { account }, orderBy: { id: "asc" } },
    },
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
            {d.revisedFrom && (
              <Fact label="Hasil edit dari">
                <Link href={`${k.path}/${d.revisedFrom.id}`} className="ipos-link">
                  {d.revisedFrom.number}
                </Link>
              </Fact>
            )}
            {d.revisedBy && (
              <Fact label="Diedit menjadi">
                <Link href={`${k.path}/${d.revisedBy.id}`} className="ipos-link">
                  {d.revisedBy.number}
                </Link>
              </Fact>
            )}
          </Info>
          <div className="ipos-table-wrap ipos-table-scroll">
            <table className="ipos-table" aria-label={k.other}>
              <thead>
                <tr>
                  <th>{k.other}</th>
                  {type !== "TRANSFER" && <th>Keterangan</th>}
                  <th className="text-right">Jumlah (Rp)</th>
                </tr>
              </thead>
              <tbody>
                {d.lines.map((l) => (
                  <tr key={l.id}>
                    <td>
                      {l.account.code} {l.account.name}
                    </td>
                    {type !== "TRANSFER" && <td>{l.note ?? "-"}</td>}
                    <td className="num">{rp(l.amount)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={type === "TRANSFER" ? 1 : 2}>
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
            {d.status === "POSTED" && allow(`${k.menu}.create`) && allow(`${k.menu}.delete`) && (
              <Link href={`${k.path}/baru?dari=${d.id}`} className="ipos-btn ipos-btn-primary">
                <Pencil size={14} /> Edit
              </Link>
            )}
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
          <div className="ipos-card-title">Hapus {k.title.toLowerCase()}</div>
          <div className="ipos-card-body flex flex-col gap-4">
            <p>
              Hapus berarti membatalkan: jurnalnya dibalik bertanggal hari ini dan transaksinya tetap terlihat di daftar
              berstatus batal.
            </p>
            <ActionForm action={batalKas} label="Hapus">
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
