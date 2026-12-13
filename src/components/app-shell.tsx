import Link from "next/link";
import { Suspense } from "react";
import { Building2, LogOut } from "lucide-react";
import { logout } from "@/app/login/actions";
import { requireBranch } from "@/lib/core/auth";
import { FreshPage } from "@/components/fresh-page";
import { MobileNavButton } from "@/components/mobile-nav";
import { QuickFind } from "@/components/quick-find";
import { SidebarNav, type NavGroup } from "@/components/sidebar-nav";
import { UserMenu } from "@/components/user-menu";
import { Skeleton } from "@/components/skeleton";

type NavEntry = { label: string; href: string; icon: string; permission?: string };
type NavSection = { title: string; flat?: boolean; links: NavEntry[] };

const navigation: NavSection[] = [
  { title: "Utama", flat: true, links: [{ label: "Dashboard", href: "/", icon: "dashboard" }] },
  {
    title: "Master data",
    links: [
      { label: "Item", href: "/item", icon: "item", permission: "item.view" },
      { label: "Promo", href: "/promo", icon: "promo", permission: "promo.view" },
      { label: "Supplier", href: "/supplier", icon: "supplier", permission: "supplier.view" },
      { label: "Pelanggan", href: "/pelanggan", icon: "customer", permission: "pelanggan.view" },
      { label: "Sales", href: "/sales", icon: "sales", permission: "sales.view" },
      { label: "Grup Pelanggan", href: "/grup", icon: "customerGroup", permission: "grup.view" },
      { label: "Wilayah", href: "/wilayah", icon: "region", permission: "wilayah.view" },
      { label: "Gudang", href: "/gudang", icon: "warehouse", permission: "gudang.view" },
      { label: "Satuan", href: "/satuan", icon: "unit", permission: "satuan.view" },
      { label: "Jenis", href: "/jenis", icon: "category", permission: "jenis.view" },
      { label: "Merek", href: "/merek", icon: "brand", permission: "merek.view" },
      { label: "Bank", href: "/bank", icon: "bank", permission: "bank.view" },
      { label: "E-Money", href: "/emoney", icon: "emoney", permission: "emoney.view" },
      { label: "Kartu Stok Barang", href: "/kartu-stok", icon: "≣", permission: "item.view" },
    ],
  },
  {
    title: "Pembelian",
    links: [
      { label: "Pesanan Pembelian", href: "/pembelian/pesanan", icon: "purchaseOrder", permission: "pesananbeli.view" },
      { label: "Faktur Pembelian", href: "/pembelian/faktur", icon: "purchaseInvoice", permission: "pembelian.view" },
      { label: "Retur Pembelian", href: "/pembelian/retur", icon: "purchaseReturn", permission: "returbeli.view" },
      { label: "Pembayaran Hutang", href: "/pembelian/pembayaran", icon: "emoney", permission: "bayarhutang.view" },
      { label: "History Harga Beli", href: "/pembelian/harga", icon: "priceHistory", permission: "pembelian.view" },
    ],
  },
  {
    title: "Penjualan",
    links: [
      { label: "Pesanan Penjualan", href: "/penjualan/pesanan", icon: "purchaseOrder", permission: "pesananjual.view" },
      { label: "Faktur Penjualan", href: "/penjualan/faktur", icon: "purchaseInvoice", permission: "penjualan.view" },
      { label: "Retur Penjualan", href: "/penjualan/retur", icon: "purchaseReturn", permission: "returjual.view" },
      { label: "Pembayaran Piutang", href: "/penjualan/pembayaran", icon: "emoney", permission: "bayarpiutang.view" },
      { label: "History Harga Jual", href: "/penjualan/harga", icon: "priceHistory", permission: "penjualan.view" },
      { label: "Kasir", href: "/kasir", icon: "cashier", permission: "kasir.create" },
      { label: "Nota Kasir", href: "/kasir/nota", icon: "account", permission: "kasir.view" },
      { label: "Shift Kasir", href: "/kasir/shift", icon: "shift", permission: "kasir.view" },
      { label: "Pengaturan Kasir", href: "/kasir/pengaturan", icon: "settings", permission: "kasirset.view" },
    ],
  },
  {
    title: "PERSEDIAAN",
    links: [
      { label: "Item Masuk", href: "/persediaan/masuk", icon: "stockIn", permission: "itemmasuk.view" },
      { label: "Item Keluar", href: "/persediaan/keluar", icon: "stockOut", permission: "itemkeluar.view" },
      { label: "Transfer Gudang", href: "/persediaan/transfer", icon: "transfer", permission: "transfer.view" },
      { label: "Stok Opname", href: "/persediaan/opname", icon: "opname", permission: "opname.view" },
      { label: "Stok Minimum", href: "/persediaan/minimum", icon: "lowStock", permission: "stokminimum.view" },
      { label: "Mutasi Stok", href: "/persediaan/mutasi", icon: "stockControl", permission: "mutasi.view" },
      { label: "Saldo Awal Item", href: "/saldo-awal", icon: "▤", permission: "saldoawal.view" },
    ],
  },
  {
    title: "Akuntansi",
    links: [
      { label: "Daftar Akun", href: "/daftar-akun", icon: "account", permission: "akun.view" },
      { label: "Setting Perkiraan", href: "/perkiraan", icon: "settings", permission: "perkiraan.view" },
      { label: "Kas Masuk", href: "/kas/masuk", icon: "cashIn", permission: "kasmasuk.view" },
      { label: "Kas Keluar", href: "/kas/keluar", icon: "cashOut", permission: "kaskeluar.view" },
      { label: "Transfer Kas", href: "/kas/transfer", icon: "transfer", permission: "kastransfer.view" },
      { label: "Jurnal", href: "/jurnal", icon: "≣", permission: "jurnal.view" },
      { label: "Saldo Awal Perkiraan", href: "/saldo-awal/perkiraan", icon: "account", permission: "saldoakun.view" },
      { label: "Saldo Awal Hutang", href: "/saldo-awal/hutang", icon: "supplier", permission: "saldohutang.view" },
      { label: "Saldo Awal Piutang", href: "/saldo-awal/piutang", icon: "customer", permission: "saldopiutang.view" },
    ],
  },
  {
    title: "Proses Data",
    links: [
      { label: "Proses Bulanan dan Tahunan", href: "/tutup-buku", icon: "closing", permission: "tutupbuku.view" },
    ],
  },
  {
    title: "Pengaturan",
    links: [
      { label: "Pengguna", href: "/pengguna", icon: "user", permission: "user.view" },
      { label: "Role & Hak Akses", href: "/role", icon: "role", permission: "role.view" },
      { label: "Data Perusahaan", href: "/perusahaan", icon: "company", permission: "perusahaan.view" },
      { label: "Nomor Transaksi", href: "/nomor", icon: "transactionNumber", permission: "nomor.view" },
    ],
  },
];

type ShellProps = {
  children: React.ReactNode;
  active?: string;
  title?: string;
  description?: string;
  actions?: React.ReactNode;
};

async function AppShellInner({ children, active = "/", title, description, actions }: ShellProps) {
  const { user, branch } = await requireBranch();
  const permissions = user.role.permissions;
  const canSee = (permission?: string) => !permission || permissions.includes("*") || permissions.includes(permission);

  // izin diperiksa di server; ke komponen client hanya dikirim menu yang boleh dilihat
  const groups: NavGroup[] = navigation
    .map((group) => ({
      title: group.title,
      flat: group.flat,
      links: group.links
        .filter((link) => canSee(link.permission))
        .map(({ label, href, icon }) => ({ label, href, icon })),
    }))
    .filter((group) => group.links.length > 0);

  return (
    <div className="ipos-shell">
      <aside className="ipos-sidebar" id="ipos-sidebar">
        <Link href="/" className="ipos-brand">
          <span className="ipos-brand-mark">
            <Building2 size={18} strokeWidth={2.2} />
          </span>
          <span>
            iPos <b>Web</b>
          </span>
        </Link>
        <nav className="ipos-nav">
          <SidebarNav groups={groups} active={active} />
        </nav>
      </aside>
      <div className="ipos-main">
        <header className="ipos-topbar">
          <div className="ipos-topbar-left">
            <MobileNavButton />
            <div className="ipos-breadcrumb">
              iPos Web <span>/</span> {title ?? "Dashboard"}
            </div>
          </div>
          <div className="ipos-topbar-right">
            {canSee("item.view") && <QuickFind />}
            <span className="ipos-branch-pill">
              <Building2 size={13} />
              {branch.name}
            </span>
            <UserMenu username={user.username} role={user.role.name}>
              <form action={logout}>
                <button type="submit" className="ipos-menu-item ipos-menu-item-danger" role="menuitem">
                  <LogOut size={16} /> Keluar
                </button>
              </form>
            </UserMenu>
          </div>
        </header>
        <main className="ipos-content">
          {(title || actions) && (
            <div className="ipos-page-heading">
              <div>
                <h1>{title}</h1>
                {description && <p>{description}</p>}
              </div>
              {actions && <div className="ipos-page-actions">{actions}</div>}
            </div>
          )}
          <FreshPage>{children}</FreshPage>
        </main>
        <footer className="ipos-footer">iPos Web · Sistem Informasi Penjualan & Persediaan</footer>
      </div>
    </div>
  );
}

// pembungkus: pembacaan sesi login harus berada di dalam Suspense
export function AppShell(props: ShellProps) {
  return (
    <Suspense fallback={<Skeleton />}>
      <AppShellInner {...props} />
    </Suspense>
  );
}
