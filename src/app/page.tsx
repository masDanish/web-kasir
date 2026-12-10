import { Suspense } from "react";
import { AlertTriangle, Calculator, Receipt, TrendingUp } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { requireBranch } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

async function DashboardData() {
  const { branch } = await requireBranch();
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const end = new Date(start); end.setDate(end.getDate() + 1);
  const yesterdayStart = new Date(start); yesterdayStart.setDate(yesterdayStart.getDate() - 1);
  const yesterdayEnd = new Date(start);

  const [sales, yesterdaySales, itemCount, items, overdue] = await Promise.all([
    prisma.document.aggregate({
      where: { branchId: branch.id, type: { in: ["SALE", "POS_SALE"] }, status: "POSTED", date: { gte: start, lt: end } },
      _sum: { total: true }, _count: { _all: true },
    }),
    prisma.document.aggregate({
      where: { branchId: branch.id, type: { in: ["SALE", "POS_SALE"] }, status: "POSTED", date: { gte: yesterdayStart, lt: yesterdayEnd } },
      _sum: { total: true }, _count: { _all: true },
    }),
    prisma.item.count({ where: { active: true } }),
    prisma.item.findMany({
      where: { active: true, type: "GOODS" },
      include: { balances: { where: { warehouse: { branchId: branch.id } } } },
      orderBy: { name: "asc" },
    }),
    prisma.document.findMany({
      where: { branchId: branch.id, type: "SALE", status: "POSTED", dueDate: { lt: now }, customerId: { not: null } },
      include: { customer: true, allocations: true },
      orderBy: { dueDate: "asc" }, take: 5,
    }),
  ]);

  const todayTotal = Number(sales._sum.total ?? 0);
  const yesterdayTotal = Number(yesterdaySales._sum.total ?? 0);
  const transactionCount = sales._count._all;
  const comparison = yesterdayTotal === 0
    ? "—"
    : `${todayTotal >= yesterdayTotal ? "+" : ""}${(((todayTotal - yesterdayTotal) / yesterdayTotal) * 100).toFixed(1).replace(".", ",")}% dibanding kemarin`;

  const lowStock = items.map((item) => {
    const stock = item.balances.reduce((sum, balance) => sum + Number(balance.qty), 0);
    return { id: item.id, name: item.name, stock, minimum: Number(item.minStock) };
  }).filter((item) => item.stock < item.minimum).slice(0, 5);

  const overdueRows = overdue.map((doc) => ({
    number: doc.number, customer: doc.customer?.name ?? "Pelanggan",
    days: Math.max(0, Math.floor((now.getTime() - (doc.dueDate?.getTime() ?? now.getTime())) / 86400000)),
    remaining: Math.max(0, Number(doc.total) - doc.allocations.reduce((sum, a) => sum + Number(a.amount), 0)),
  })).filter((doc) => doc.remaining > 0);

  const rupiah = (value: number) => new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(value);
  const average = transactionCount > 0 ? rupiah(todayTotal / transactionCount) : "—";

  return (
    <>
      <div className="ipos-grid" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(190px,1fr))", marginBottom: 14 }}>
        <div className="ipos-stat">
          <div className="ipos-stat-label"><TrendingUp size={16} /> Penjualan hari ini</div>
          <div className="ipos-stat-value">{rupiah(todayTotal)}</div>
          <div className="ipos-stat-note">{comparison}</div>
        </div>
        <div className="ipos-stat">
          <div className="ipos-stat-label"><Receipt size={16} /> Jumlah transaksi hari ini</div>
          <div className="ipos-stat-value">{transactionCount.toLocaleString("id-ID")}</div>
          <div className="ipos-stat-note">Transaksi berhasil tercatat</div>
        </div>
        <div className="ipos-stat">
          <div className="ipos-stat-label"><Calculator size={16} /> Rata-rata nilai per transaksi</div>
          <div className="ipos-stat-value">{average}</div>
          <div className="ipos-stat-note">Berdasarkan transaksi hari ini</div>
        </div>
        <div className="ipos-stat">
          <div className="ipos-stat-label"><AlertTriangle size={16} /> Item di bawah stok minimum</div>
          <div className="ipos-stat-value" style={{ color: lowStock.length ? "var(--danger)" : "inherit" }}>{lowStock.length}</div>
          <div className="ipos-stat-note">Dari {itemCount.toLocaleString("id-ID")} item aktif</div>
        </div>
      </div>
      <div className="ipos-grid" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(310px,1fr))" }}>
        <section className="ipos-card">
          <div className="ipos-card-title">Stok di bawah minimum</div>
          <div className="ipos-table-wrap">
            <table className="ipos-table"><thead><tr><th>Item</th><th className="num">Stok</th><th className="num">Minimum</th></tr></thead>
              <tbody>{lowStock.length ? lowStock.map((item) => <tr key={item.id}><td>{item.name}</td><td className="num" style={{ color: "var(--danger)", fontWeight: 700 }}>{item.stock}</td><td className="num">{item.minimum}</td></tr>) : <tr><td colSpan={3} className="ipos-muted">Tidak ada item di bawah stok minimum.</td></tr>}</tbody>
            </table>
          </div>
        </section>
        <section className="ipos-card">
          <div className="ipos-card-title">Piutang jatuh tempo</div>
          <div className="ipos-table-wrap">
            <table className="ipos-table"><thead><tr><th>Pelanggan</th><th>Faktur</th><th>Umur</th><th className="num">Sisa</th></tr></thead>
              <tbody>{overdueRows.length ? overdueRows.map((doc) => <tr key={doc.number}><td>{doc.customer}</td><td>{doc.number}</td><td>{doc.days} hr</td><td className="num">{rupiah(doc.remaining)}</td></tr>) : <tr><td colSpan={4} className="ipos-muted">Tidak ada piutang jatuh tempo.</td></tr>}</tbody>
            </table>
          </div>
        </section>
      </div>
    </>
  );
}

export default function Home() {
  return <AppShell active="/" title="Dashboard" description="Ringkasan aktivitas bisnis hari ini.">
    <Suspense fallback={<Skeleton />}><DashboardData /></Suspense>
  </AppShell>;
}
