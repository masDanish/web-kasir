import Link from "next/link";
import { RotateCcw, Search } from "lucide-react";
import { AddLink } from "@/components/page-intro";
import { rp, tanggal } from "@/lib/core/format";
import { DetailLink, EmptyRow } from "@/components/list-parts";
import { Pager } from "@/components/pager";
import { Skeleton } from "@/components/skeleton";
import { Suspense } from "react";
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
    ...(q ? { OR: [{ number: like(q) }, { refNo: like(q) }, { note: like(q) }] } : {}),
  };
  const total = await prisma.journal.count({ where });
  const info = await pageInfo(total, page);
  const rows = await prisma.journal.findMany({
    where,
    include: { lines: { select: { debit: true } } },
    orderBy: [{ date: "desc" }, { id: "desc" }],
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
              Dari tanggal
              <input name="from" type="date" defaultValue={from} />
            </label>
            <label className="ipos-field">
              Sampai tanggal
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
              Cari nomor, referensi, atau keterangan
              <input name="q" defaultValue={q} />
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
          <table className="ipos-table" aria-label="Jurnal">
            <thead>
              <tr>
                <th>Nomor</th>
                <th>Tanggal</th>
                <th>Jenis</th>
                <th>Referensi</th>
                <th>Keterangan</th>
                <th className="text-right">Total (Rp)</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <EmptyRow span={7}>Tidak ada jurnal pada pencarian ini.</EmptyRow>
              ) : (
                rows.map((r) => (
                  <tr key={r.id}>
                    <td>{r.number}</td>
                    <td>{tanggal(r.date, branch.timezone)}</td>
                    <td>{journalLabel(r.refType)}</td>
                    <td>{r.refNo ?? "-"}</td>
                    <td>{r.note ?? ""}</td>
                    <td className="num">{rp(r.lines.reduce((s, l) => s + Number(l.debit), 0))}</td>
                    <td>
                      <DetailLink href={`/jurnal/${r.id}`} name={r.number} />
                    </td>
                  </tr>
                ))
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
  return <AddLink href="/jurnal/baru" label="Jurnal manual baru" />;
}

export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <AppShell
      active="/jurnal"
      title="Jurnal"
      description="Semua jurnal cabang ini, otomatis dari transaksi maupun manual. Jurnal tidak diubah; koreksi dengan jurnal pembalik."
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
