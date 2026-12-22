import Link from "next/link";
import { RotateCcw, Search } from "lucide-react";
import { AddLink } from "@/components/page-intro";
import { rp, tanggal } from "@/lib/core/format";
import { EmptyRow } from "@/components/list-parts";
import { Pager } from "@/components/pager";
import { Skeleton } from "@/components/skeleton";
import { Fragment, Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { can, requirePermission } from "@/lib/core/auth";
import { journalLabel } from "@/lib/accounting/journal-view";
import { localDate, startOfLocalDay } from "@/lib/core/dates";
import { pageInfo, readParams } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";
import { addDays } from "@/lib/stock/stock-card";

type Raw = string | string[] | undefined;
type SP = Promise<{ q?: Raw; page?: Raw; from?: Raw; to?: Raw; jenis?: Raw }>;
const one = (v: Raw) => ((Array.isArray(v) ? v[0] : v) ?? "").trim();

async function Isi({ searchParams }: { searchParams: SP }) {
  const { branch } = await requirePermission("jurnal.view");
  const sp = await searchParams;
  const { q, page } = readParams(sp);
  const today = localDate(new Date(), branch.timezone);
  const from = one(sp.from) || `${today.slice(0, 8)}01`;
  const to = one(sp.to) || today;
  const jenis = one(sp.jenis);
  const fromDate = startOfLocalDay(from, branch.timezone);
  const nextDay = addDays(to, 1);
  const toDate = nextDay ? startOfLocalDay(nextDay, branch.timezone) : null;

  const types = await prisma.journal.groupBy({
    by: ["refType"],
    where: { branchId: branch.id },
    orderBy: { refType: "asc" },
  });
  const like = (v: string) => ({ contains: v, mode: "insensitive" as const });
  const where = {
    branchId: branch.id,
    ...(fromDate && toDate ? { date: { gte: fromDate, lt: toDate } } : {}),
    ...(jenis ? { refType: jenis } : {}),
    ...(q
      ? {
          OR: [
            { number: like(q) },
            { refNo: like(q) },
            { note: like(q) },
            { lines: { some: { account: { OR: [{ code: like(q) }, { name: like(q) }] } } } },
          ],
        }
      : {}),
  };
  const total = await prisma.journal.count({ where });
  const info = await pageInfo(total, page);
  const rows = await prisma.journal.findMany({
    where,
    // seperti Daftar Jurnal iPOS: dikelompokkan per tanggal lalu per nomor transaksi, baris per akun
    include: {
      lines: { include: { account: { select: { code: true, name: true } } }, orderBy: { id: "asc" } },
    },
    orderBy: [{ date: "asc" }, { id: "asc" }],
    skip: info.skip,
    take: info.take,
  });
  const link = (p: number) =>
    `/jurnal?${new URLSearchParams({ ...(q ? { q } : {}), from, to, ...(jenis ? { jenis } : {}), page: String(p) })}`;

  return (
    <section className="ipos-card">
      <div className="ipos-card-body flex flex-col gap-4">
        <form
          key={JSON.stringify([from, to, jenis, q])}
          action="/jurnal"
          method="get"
          className="flex flex-col gap-4"
          role="search"
        >
          <div className="ipos-form-grid">
            <label className="ipos-field">
              Periode
              <input name="from" type="date" defaultValue={from} />
            </label>
            <label className="ipos-field">
              s/d
              <input name="to" type="date" defaultValue={to} />
            </label>
            <label className="ipos-field">
              Jenis
              <select name="jenis" defaultValue={jenis}>
                <option value="">(Semua)</option>
                {types.map((t) => (
                  <option key={t.refType} value={t.refType}>
                    {journalLabel(t.refType)}
                  </option>
                ))}
              </select>
            </label>
            <label className="ipos-field">
              Kata Kunci
              <input name="q" defaultValue={q} placeholder="Nomor, akun, atau keterangan" />
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button className="ipos-btn ipos-btn-primary">
              <Search size={14} /> Tampilkan
            </button>
            <Link href="/jurnal" className="ipos-btn">
              <RotateCcw size={13} /> Reset
            </Link>
            <span className="ipos-table-count">{total.toLocaleString("id-ID")} jurnal</span>
          </div>
        </form>
        <div className="ipos-table-wrap ipos-table-scroll">
          <table className="ipos-table" aria-label="Daftar jurnal">
            <thead>
              <tr>
                <th>Kode Acc</th>
                <th>Nama Acc</th>
                <th>Keterangan</th>
                <th className="text-right">Debet (Rp)</th>
                <th className="text-right">Kredit (Rp)</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <EmptyRow span={5}>Tidak ada jurnal pada periode dan kata kunci ini.</EmptyRow>
              ) : (
                rows.map((r, i) => {
                  const day = tanggal(r.date, branch.timezone);
                  const newDay = i === 0 || tanggal(rows[i - 1].date, branch.timezone) !== day;
                  return (
                    <Fragment key={r.id}>
                      {newDay && (
                        <tr className="ipos-group-row">
                          <td colSpan={5}>
                            <b>Tanggal: {day}</b>
                          </td>
                        </tr>
                      )}
                      <tr className="ipos-group-row">
                        <td colSpan={5}>
                          No Transaksi:{" "}
                          <Link href={`/jurnal/${r.id}`} className="ipos-link">
                            <b>{r.number}</b>
                          </Link>{" "}
                          <span className="ipos-muted">
                            {r.isAdjustment ? "Penyesuaian" : journalLabel(r.refType)}
                            {r.refNo ? `, ${r.refNo}` : ""}
                          </span>
                        </td>
                      </tr>
                      {r.lines.map((l) => (
                        <tr key={l.id}>
                          <td>{l.account.code}</td>
                          <td>{l.account.name}</td>
                          <td>{r.note ?? ""}</td>
                          <td className="num">{l.debit.isZero() ? "" : rp(l.debit)}</td>
                          <td className="num">{l.credit.isZero() ? "" : rp(l.credit)}</td>
                        </tr>
                      ))}
                    </Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <Pager current={info.current} pages={info.pages} total={total} link={link} />
      </div>
    </section>
  );
}

async function NewButton() {
  const { user } = await requirePermission("jurnal.view");
  if (!can(user.role.permissions, "jurnal.create")) return null;
  return <AddLink href="/jurnal/baru" label="Tambah" />;
}

export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <AppShell
      active="/jurnal"
      title="Daftar Jurnal"
      description="Semua jurnal cabang ini, dari transaksi maupun manual. Jurnal manual bisa diedit dan dihapus dari rinciannya; jurnal dokumen lewat dokumennya."
      actions={
        <Suspense fallback={null}>
          <NewButton />
        </Suspense>
      }
    >
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
