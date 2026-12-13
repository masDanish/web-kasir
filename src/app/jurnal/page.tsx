import Link from "next/link";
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
const rp = (n: number) => n.toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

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
  const info = pageInfo(total, page);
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
      <div className="ipos-card-body flex flex-col gap-3">
        <form action="/jurnal" method="get" className="ipos-form-grid">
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
          <div className="flex items-end gap-3">
            <button className="ipos-btn">Tampilkan</button>
            <Link href="/jurnal" className="self-center underline">
              Reset
            </Link>
          </div>
        </form>
        <table className="ipos-table">
          <thead>
            <tr>
              <th>Nomor</th>
              <th>Tanggal</th>
              <th>Jenis</th>
              <th>Referensi</th>
              <th>Keterangan</th>
              <th>Total (Rp)</th>
              <th>Aksi</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={7} className="p-4 text-center">
                  Tidak ada jurnal pada pencarian ini.
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.id}>
                  <td>{r.number}</td>
                  <td>{localDate(r.date, branch.timezone)}</td>
                  <td>{journalLabel(r.refType)}</td>
                  <td>{r.refNo ?? "-"}</td>
                  <td>{r.note ?? ""}</td>
                  <td>{rp(r.lines.reduce((s, l) => s + Number(l.debit), 0))}</td>
                  <td>
                    <Link href={`/jurnal/${r.id}`} className="underline">
                      Buka
                    </Link>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        <p>
          Halaman {info.current} dari {info.pages} ({total} jurnal)
        </p>
        <div className="flex gap-3">
          {info.current > 1 && (
            <Link className="underline" href={link(info.current - 1)}>
              Sebelumnya
            </Link>
          )}
          {info.current < info.pages && (
            <Link className="underline" href={link(info.current + 1)}>
              Berikutnya
            </Link>
          )}
        </div>
      </div>
    </section>
  );
}

async function NewButton() {
  const { user } = await requirePermission("jurnal.view");
  if (!can(user.role.permissions, "jurnal.create")) return null;
  return (
    <Link href="/jurnal/baru" className="ipos-btn ipos-btn-primary">
      Jurnal manual baru
    </Link>
  );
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
      <Suspense fallback={<div className="ipos-card ipos-card-body">Memuat...</div>}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
