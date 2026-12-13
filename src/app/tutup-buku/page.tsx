import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { Prisma } from "@/generated/prisma/client";
import { can, requirePermission } from "@/lib/core/auth";
import { checkPeriod, closingPlan, isYearEnd, periodEnded, previousPeriod } from "@/lib/accounting/closing";
import { periodOf } from "@/lib/accounting/journal";
import { first } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";
import { rp, waktu } from "../kasir/shift/summary";
import { bukaPeriode, tutupPeriode } from "./actions";
import { bulan } from "./period";

type SP = Promise<{ periode?: string | string[] }>;

async function Isi({ searchParams }: { searchParams: SP }) {
  const { user, branch } = await requirePermission("tutupbuku.view");
  const allow = (x: string) => can(user.role.permissions, x);
  const plan = await closingPlan(prisma);
  // penutupan pertama boleh mulai dari bulan mana saja yang sudah lewat; sesudah itu selalu berurutan
  const newest = previousPeriod(periodOf(new Date(), branch.timezone));
  const asked = first((await searchParams).periode) ?? "";
  const target = plan.next ?? (/^20\d{2}-(0[1-9]|1[0-2])$/.test(asked) ? asked : newest);
  const ready = plan.next ? plan.ready : await periodEnded(prisma, target);
  const year = isYearEnd(target);
  const checks = ready ? await checkPeriod(prisma, target) : [];
  const unbalanced = checks.some((c) => c.unbalanced > 0);
  const drafts = checks.reduce((s, c) => s + c.drafts, 0);
  const history = await prisma.closedPeriod.findMany({
    orderBy: { period: "desc" },
    take: 24,
    include: { closedBy: { select: { username: true } } },
  });
  const stock = await prisma.itemMonthlyBalance.groupBy({
    by: ["period"],
    where: { period: { in: history.map((h) => h.period) } },
    _sum: { value: true },
  });
  return (
    <div className="flex flex-col gap-5">
      <section className="ipos-card ipos-card-body flex flex-col gap-2">
        <p>
          {plan.last ? (
            <>
              Transaksi sampai <b>{bulan(plan.last)}</b> sudah terkunci di semua cabang.
            </>
          ) : (
            "Belum ada periode yang ditutup, jadi semua bulan masih bisa diubah."
          )}
        </p>
        <p className="ipos-muted">
          Setelah sebuah bulan ditutup, transaksi bertanggal di bulan itu atau sebelumnya ditolak, dan dokumennya tidak
          bisa dibatalkan.
        </p>
      </section>
      <section className="ipos-card">
        <div className="ipos-card-title">
          {year ? `Tutup tahun ${target.slice(0, 4)}` : `Tutup bulan ${bulan(target)}`}
        </div>
        <div className="ipos-card-body flex flex-col gap-4">
          {!plan.next && (
            <form className="flex flex-wrap items-end gap-3">
              <label className="ipos-field">
                <span>Mulai menutup dari bulan</span>
                <input key={target} type="month" name="periode" defaultValue={target} max={newest} required />
              </label>
              <button type="submit" className="ipos-btn">
                Periksa
              </button>
            </form>
          )}
          {!ready ? (
            <p>{bulan(target)} belum lewat di semua cabang, jadi belum bisa ditutup.</p>
          ) : (
            <>
              <p>
                {year
                  ? "Saldo pendapatan, HPP, dan beban tiap cabang dipindahkan ke laba ditahan per 31 Desember. Saldo stok disimpan, lalu Desember dikunci."
                  : "Saldo stok tiap barang dan gudang disimpan, lalu bulannya dikunci."}
              </p>
              <div className="ipos-table-wrap ipos-table-scroll">
                <table className="ipos-table" aria-label="Pemeriksaan tiap cabang">
                  <thead>
                    <tr>
                      <th>Cabang</th>
                      <th className="text-right">Laba rugi belum dipindahkan (Rp)</th>
                      <th className="text-right">Draf yang belum diposting</th>
                      <th className="text-right">Jurnal tidak seimbang</th>
                    </tr>
                  </thead>
                  <tbody>
                    {checks.map((c) => (
                      <tr key={c.id}>
                        <td>
                          {c.name}
                          {!c.active && " (nonaktif)"}
                        </td>
                        <td className={`num${c.profit.isNegative() ? " ipos-danger-text" : ""}`}>{rp(c.profit)}</td>
                        <td className="num">{c.drafts}</td>
                        <td className={`num${c.unbalanced ? " ipos-danger-text" : ""}`}>{c.unbalanced}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {drafts > 0 && (
                <p className="ipos-danger-text">
                  Ada {drafts} draf sampai {bulan(target)}. Setelah ditutup, draf itu tidak bisa diposting dengan
                  tanggal lamanya.
                </p>
              )}
              {unbalanced && (
                <p className="ipos-danger-text">
                  Ada jurnal yang tidak seimbang. Periode tidak bisa ditutup sebelum itu diperbaiki.
                </p>
              )}
              {allow("tutupbuku.create") && !unbalanced && (
                <ActionForm
                  action={tutupPeriode}
                  label={year ? `Tutup tahun ${target.slice(0, 4)}` : `Tutup ${bulan(target)}`}
                >
                  <input type="hidden" name="period" value={target} />
                  <label className="flex items-center gap-2">
                    <input type="checkbox" required />
                    <span>Semua cabang sudah selesai mencatat transaksi sampai {bulan(target)}.</span>
                  </label>
                </ActionForm>
              )}
            </>
          )}
        </div>
      </section>
      {plan.last && allow("tutupbuku.delete") && (
        <section className="ipos-card">
          <div className="ipos-card-title">Buka lagi {bulan(plan.last)}</div>
          <div className="ipos-card-body flex flex-col gap-4">
            <p>
              Hanya periode terakhir yang bisa dibuka.{" "}
              {isYearEnd(plan.last)
                ? "Jurnal tutup tahunnya dibalik, jadi saldo laba rugi kembali seperti semula."
                : "Saldo stok bulan itu dihapus dan dihitung lagi saat ditutup kembali."}
            </p>
            <ActionForm action={bukaPeriode} label={`Buka ${bulan(plan.last)}`}>
              <input type="hidden" name="period" value={plan.last} />
              <label className="flex items-center gap-2">
                <input type="checkbox" required />
                <span>Saya mengerti transaksi di bulan itu bisa diubah lagi oleh semua cabang.</span>
              </label>
            </ActionForm>
          </div>
        </section>
      )}
      {history.length > 0 && (
        <section className="ipos-card">
          <div className="ipos-card-title">Periode yang sudah ditutup</div>
          <div className="ipos-card-body ipos-table-wrap ipos-table-scroll">
            <table className="ipos-table" aria-label="Periode yang sudah ditutup">
              <thead>
                <tr>
                  <th>Periode</th>
                  <th>Ditutup</th>
                  <th>Oleh</th>
                  <th className="text-right">Nilai stok semua cabang (Rp)</th>
                </tr>
              </thead>
              <tbody>
                {history.map((h) => (
                  <tr key={h.period}>
                    <td>{bulan(h.period)}</td>
                    <td>{waktu(h.closedAt, branch.timezone)}</td>
                    <td>{h.closedBy?.username ?? "-"}</td>
                    <td className="num">
                      {rp(stock.find((s) => s.period === h.period)?._sum.value ?? new Prisma.Decimal(0))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <AppShell
      active="/tutup-buku"
      title="Proses Bulanan dan Tahunan"
      description="Kunci bulan yang sudah selesai dan pindahkan laba rugi di akhir tahun. Berlaku untuk semua cabang."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
