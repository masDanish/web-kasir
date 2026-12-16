import { Suspense } from "react";
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Calculator, Minus, Receipt, TrendingUp } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { TableCard } from "@/components/data-table";
import { Skeleton } from "@/components/skeleton";
import { readGeneral } from "@/lib/core/app-settings";
import { can, requireBranch } from "@/lib/core/auth";
import { localDate, startOfLocalDay } from "@/lib/core/dates";
import { prisma } from "@/lib/core/prisma";
import { openBills } from "@/lib/accounting/settlement";
import { countLowStock, listLowStock } from "@/lib/stock/stock-report";

type Bill = { id: number; number: string; party: string; days: number; remaining: number };

async function DashboardData() {
  const { user, branch } = await requireBranch();
  const { remindDays } = await readGeneral();
  // batas hari mengikuti zona waktu cabang, bukan jam server
  const DAY = 86_400_000;
  const dayStart = (at: number) => startOfLocalDay(localDate(new Date(at), branch.timezone), branch.timezone)!;
  const start = dayStart(new Date().getTime());
  const end = new Date(start.getTime() + DAY);
  const yesterdayStart = new Date(start.getTime() - DAY);
  const yesterdayEnd = new Date(start);
  const everywhere = { branchId: branch.id, warehouseId: null, categoryId: null, q: "" };

  const dueBefore = remindDays === 0 ? start : new Date(start.getTime() + (remindDays + 1) * DAY); // 0 = hanya yang sudah lewat
  const seesDebt = can(user.role.permissions, "bayarhutang.view");
  const [sales, yesterdaySales, itemCount, lowRows, lowCount, overdue, debts] = await Promise.all([
    prisma.document.aggregate({
      where: {
        branchId: branch.id,
        type: { in: ["SALE", "POS_SALE"] },
        status: "POSTED",
        date: { gte: start, lt: end },
      },
      _sum: { total: true },
      _count: { _all: true },
    }),
    prisma.document.aggregate({
      where: {
        branchId: branch.id,
        type: { in: ["SALE", "POS_SALE"] },
        status: "POSTED",
        date: { gte: yesterdayStart, lt: yesterdayEnd },
      },
      _sum: { total: true },
      _count: { _all: true },
    }),
    prisma.item.count({ where: { active: true } }),
    listLowStock(prisma, everywhere, { skip: 0, take: 5 }),
    countLowStock(prisma, everywhere),
    openBills(prisma, "piutang", { branchId: branch.id, dueBefore, take: 5 }),
    seesDebt ? openBills(prisma, "hutang", { branchId: branch.id, dueBefore, take: 5 }) : [],
  ]);

  const todayTotal = Number(sales._sum.total ?? 0);
  const yesterdayTotal = Number(yesterdaySales._sum.total ?? 0);
  const transactionCount = sales._count._all;
  // selisih terhadap kemarin dalam persen; null bila kemarin tidak ada penjualan (tidak bisa dibandingkan)
  const delta = yesterdayTotal === 0 ? null : ((todayTotal - yesterdayTotal) / yesterdayTotal) * 100;

  // daftarnya hanya 5 teratas, jumlahnya dari semua barang
  const lowStock = lowRows.map((r) => ({ id: r.id, name: r.name, stock: Number(r.stock), minimum: Number(r.minimum) }));

  const billRows = (bills: typeof overdue) =>
    bills.map((doc, i) => ({
      id: i + 1,
      number: doc.externalNo ?? doc.number,
      party: doc.party,
      days: doc.dueDate ? Math.round((start.getTime() - dayStart(doc.dueDate.getTime()).getTime()) / DAY) : 0,
      remaining: Number(doc.balance),
    }));

  const rupiah = (value: number) =>
    new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(value);
  const billColumns = (party: string) => [
    { header: party, cell: (doc: Bill) => doc.party },
    { header: "Faktur", cell: (doc: Bill) => doc.number },
    {
      header: "Jatuh tempo",
      cell: (doc: Bill) =>
        doc.days > 0 ? `lewat ${doc.days} hr` : doc.days === 0 ? "hari ini" : `${-doc.days} hr lagi`,
    },
    { header: "Sisa", className: "num", cell: (doc: Bill) => rupiah(doc.remaining) },
  ];
  const average = transactionCount > 0 ? rupiah(todayTotal / transactionCount) : "—";

  return (
    <div className="flex flex-col gap-5">
      <div className="ipos-grid ipos-grid-stats">
        {/* hanya angka terpenting yang dibuat menonjol; sisanya tenang */}
        <div className="ipos-stat ipos-stat-featured">
          <div className="ipos-stat-top">
            <div className="ipos-stat-label">Penjualan hari ini</div>
            <span className="ipos-stat-chip ipos-stat-chip-primary">
              <TrendingUp size={17} />
            </span>
          </div>
          <div className="ipos-stat-value">{rupiah(todayTotal)}</div>
          <div className="ipos-stat-note flex flex-wrap items-center gap-2">
            {delta === null ? (
              <span>Belum ada penjualan kemarin sebagai pembanding</span>
            ) : (
              <>
                <span
                  className={`ipos-stat-delta ${delta > 0 ? "ipos-stat-delta-up" : delta < 0 ? "ipos-stat-delta-down" : "ipos-stat-delta-flat"}`}
                >
                  {delta > 0 ? (
                    <ArrowUpRight size={13} />
                  ) : delta < 0 ? (
                    <ArrowDownRight size={13} />
                  ) : (
                    <Minus size={13} />
                  )}
                  {delta > 0 ? "+" : ""}
                  {delta.toFixed(1).replace(".", ",")}%
                </span>
                <span>dibanding kemarin</span>
              </>
            )}
          </div>
        </div>
        <div className="ipos-stat">
          <div className="ipos-stat-top">
            <div className="ipos-stat-label">Transaksi hari ini</div>
            <span className="ipos-stat-chip ipos-stat-chip-success">
              <Receipt size={16} />
            </span>
          </div>
          <div className="ipos-stat-value ipos-stat-value-calm">{transactionCount.toLocaleString("id-ID")}</div>
          <div className="ipos-stat-note">Transaksi berhasil tercatat</div>
        </div>
        <div className="ipos-stat">
          <div className="ipos-stat-top">
            <div className="ipos-stat-label">Rata-rata per transaksi</div>
            <span className="ipos-stat-chip">
              <Calculator size={16} />
            </span>
          </div>
          <div className="ipos-stat-value ipos-stat-value-calm">{average}</div>
          <div className="ipos-stat-note">Berdasarkan transaksi hari ini</div>
        </div>
        <div className="ipos-stat">
          <div className="ipos-stat-top">
            <div className="ipos-stat-label">Di bawah stok minimum</div>
            <span className={`ipos-stat-chip ${lowCount ? "ipos-stat-chip-danger" : "ipos-stat-chip-success"}`}>
              <AlertTriangle size={16} />
            </span>
          </div>
          <div className={`ipos-stat-value ipos-stat-value-calm ${lowCount ? "ipos-danger-text" : ""}`}>
            {lowCount.toLocaleString("id-ID")}
          </div>
          <div className="ipos-stat-note">Dari {itemCount.toLocaleString("id-ID")} item aktif</div>
        </div>
      </div>
      <div className="ipos-grid ipos-grid-panels">
        <TableCard
          title="Stok di bawah minimum"
          rows={lowStock}
          empty="Tidak ada item di bawah stok minimum."
          columns={[
            { header: "Item", cell: (item) => item.name },
            {
              header: "Stok",
              className: "num",
              cell: (item) => <span className="ipos-danger-text">{item.stock}</span>,
            },
            { header: "Minimum", className: "num", cell: (item) => item.minimum },
          ]}
        />
        <TableCard
          title="Piutang jatuh tempo"
          rows={billRows(overdue)}
          empty="Tidak ada piutang jatuh tempo."
          columns={billColumns("Pelanggan")}
        />
        {seesDebt && (
          <TableCard
            title="Hutang jatuh tempo"
            rows={billRows(debts)}
            empty="Tidak ada hutang jatuh tempo."
            columns={billColumns("Supplier")}
          />
        )}
      </div>
    </div>
  );
}

export default function Home() {
  return (
    <AppShell active="/" title="Dashboard" description="Ringkasan aktivitas bisnis hari ini.">
      <Suspense fallback={<Skeleton />}>
        <DashboardData />
      </Suspense>
    </AppShell>
  );
}
