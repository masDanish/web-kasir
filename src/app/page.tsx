import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { requireBranch } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { logout } from "./login/actions";

async function DashboardData() {
  const { user, branch } = await requireBranch();
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const end = new Date(start); end.setDate(end.getDate() + 1);

  const [sales, itemCount, usersCount, items, overdue] = await Promise.all([
    prisma.document.aggregate({
      where: { branchId: branch.id, type: { in: ["SALE", "POS_SALE"] }, status: "POSTED", date: { gte: start, lt: end } },
      _sum: { total: true }, _count: { _all: true },
    }),
    prisma.item.count({ where: { active: true } }),
    prisma.user.count({ where: { branches: { some: { branchId: branch.id } } } }),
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

  return (
    <>
      <div className="ipos-grid" style={{gridTemplateColumns:"repeat(auto-fit,minmax(190px,1fr))", marginBottom:14}}>
        <div className="ipos-stat"><div className="ipos-stat-label">▤ Penjualan hari ini</div><div className="ipos-stat-value">{rupiah(Number(sales._sum.total ?? 0))}</div><div className="ipos-stat-note">{sales._count._all} transaksi tercatat</div></div>
        <div className="ipos-stat"><div className="ipos-stat-label">◷ Item di bawah stok minimum</div><div className="ipos-stat-value" style={{color:lowStock.length ? "#b33b36" : "inherit"}}>{lowStock.length}</div><div className="ipos-stat-note">Dari {itemCount.toLocaleString("id-ID")} item aktif</div></div>
        <div className="ipos-stat"><div className="ipos-stat-label">♙ Pengguna cabang</div><div className="ipos-stat-value">{usersCount}</div><div className="ipos-stat-note">Akun yang terhubung ke {branch.name}</div></div>
        <div className="ipos-stat"><div className="ipos-stat-label">▣ Cabang aktif</div><div className="ipos-stat-value" style={{fontSize:17}}>{branch.name}</div><div className="ipos-stat-note">Login sebagai {user.username}</div></div>
      </div>
      <div className="ipos-grid" style={{gridTemplateColumns:"repeat(auto-fit,minmax(310px,1fr))"}}>
        <section className="ipos-card">
          <div className="ipos-card-title">Stok di bawah minimum</div>
          <div className="ipos-table-wrap">
            <table className="ipos-table"><thead><tr><th>ITEM</th><th className="num">STOK</th><th className="num">MINIMUM</th></tr></thead>
              <tbody>{lowStock.length ? lowStock.map((item) => <tr key={item.id}><td>{item.name}</td><td className="num" style={{color:"#b33b36",fontWeight:700}}>{item.stock}</td><td className="num">{item.minimum}</td></tr>) : <tr><td colSpan={3} className="ipos-muted">Tidak ada item di bawah stok minimum.</td></tr>}</tbody>
            </table>
          </div>
        </section>
        <section className="ipos-card">
          <div className="ipos-card-title">Piutang jatuh tempo</div>
          <div className="ipos-table-wrap">
            <table className="ipos-table"><thead><tr><th>PELANGGAN</th><th>FAKTUR</th><th>UMUR</th><th className="num">SISA</th></tr></thead>
              <tbody>{overdueRows.length ? overdueRows.map((doc) => <tr key={doc.number}><td>{doc.customer}</td><td>{doc.number}</td><td>{doc.days} hr</td><td className="num">{rupiah(doc.remaining)}</td></tr>) : <tr><td colSpan={4} className="ipos-muted">Tidak ada piutang jatuh tempo.</td></tr>}</tbody>
            </table>
          </div>
        </section>
      </div>
      <div className="flex justify-end mt-4">
        <form action={logout}><button className="ipos-btn">Keluar dari akun</button></form>
      </div>
    </>
  );
}

export default function Home() {
  return <AppShell active="/" title="Dashboard" description="Ringkasan aktivitas bisnis hari ini.">
    <Suspense fallback={<div className="ipos-card ipos-card-body">Memuat ringkasan dashboard...</div>}><DashboardData /></Suspense>
  </AppShell>;
}
