import Link from "next/link";
import { Suspense } from "react";
import { bulan } from "@/app/tutup-buku/period";
import { AppShell } from "@/components/app-shell";
import { Fact, Info } from "@/components/list-parts";
import { Skeleton } from "@/components/skeleton";
import { closingPlan, nextPeriod, yearPeriods } from "@/lib/accounting/closing";
import { periodOf } from "@/lib/accounting/journal";
import { requirePermission } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";

async function Isi() {
  const { branch } = await requirePermission("tutupbuku.view");
  const [plan, oldest] = await Promise.all([
    closingPlan(prisma),
    prisma.journal.aggregate({ where: { branchId: branch.id }, _min: { date: true } }),
  ]);
  const now = periodOf(new Date(), branch.timezone);
  const start = oldest._min.date && periodOf(oldest._min.date, branch.timezone);
  return (
    <div className="flex flex-col gap-5">
      <section className="ipos-card">
        <div className="ipos-card-title">Periode {branch.name}</div>
        <div className="ipos-card-body flex flex-col gap-4">
          <Info>
            <Fact label="Periode berjalan">{bulan(now)}</Fact>
            <Fact label="Tahun buku">{now.slice(0, 4)}</Fact>
            <Fact label="Bulan akhir tahun buku">Desember</Fact>
            <Fact label="Bulan mulai pencatatan">{start ? bulan(start) : "Belum ada transaksi"}</Fact>
            <Fact label="Terkunci sampai">{plan.last ? bulan(plan.last) : "Belum ada"}</Fact>
            <Fact label="Transaksi bisa dicatat mulai">
              {plan.last ? bulan(nextPeriod(plan.last)) : "Bulan mana saja"}
            </Fact>
          </Info>
          <p className="ipos-muted">
            Bulan mulai mengikuti transaksi pertama di cabang ini. Tahun buku selalu Januari sampai Desember.
          </p>
          <div>
            <Link href="/tutup-buku" className="ipos-btn">
              Proses Bulanan dan Tahunan
            </Link>
          </div>
        </div>
      </section>
      <section className="ipos-card">
        <div className="ipos-card-title">Bulan di tahun {now.slice(0, 4)}</div>
        <div className="ipos-card-body ipos-table-wrap">
          <table className="ipos-table" aria-label="Status tiap bulan">
            <thead>
              <tr>
                <th>Periode</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {yearPeriods(now, plan.last).map((p) => (
                <tr key={p.period}>
                  <td>{bulan(p.period)}</td>
                  <td>{p.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export default function Page() {
  return (
    <AppShell
      active="/pengaturan/periode"
      title="Periode Transaksi"
      description="Periode berjalan, tahun buku, dan bulan yang sudah terkunci."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi />
      </Suspense>
    </AppShell>
  );
}
