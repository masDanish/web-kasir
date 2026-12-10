import Link from "next/link";
import { Suspense } from "react";
import { Building2 } from "lucide-react";
import { requireBranch } from "@/lib/auth";
import { SidebarNav, type NavGroup } from "@/components/sidebar-nav";

type NavEntry = { label: string; href: string; icon: string; permission?: string };
type NavSection = { title: string; flat?: boolean; links: NavEntry[] };

const navigation: NavSection[] = [
  { title: "UTAMA", flat: true, links: [{ label: "Dashboard", href: "/", icon: "▦" }] },
  { title: "MASTER DATA", links: [
    { label: "Supplier", href: "/supplier", icon: "⇄", permission: "supplier.view" },
    { label: "Pelanggan", href: "/pelanggan", icon: "♟", permission: "pelanggan.view" },
    { label: "Sales", href: "/sales", icon: "☺", permission: "sales.view" },
    { label: "Grup Pelanggan", href: "/grup", icon: "▤", permission: "grup.view" },
    { label: "Wilayah", href: "/wilayah", icon: "◎", permission: "wilayah.view" },
    { label: "Gudang", href: "/gudang", icon: "▭", permission: "gudang.view" },
    { label: "Satuan", href: "/satuan", icon: "◫", permission: "satuan.view" },
    { label: "Jenis", href: "/jenis", icon: "▥", permission: "jenis.view" },
    { label: "Merek", href: "/merek", icon: "◈", permission: "merek.view" },
    { label: "Bank", href: "/bank", icon: "▣", permission: "bank.view" },
    { label: "E-Money", href: "/emoney", icon: "◉", permission: "emoney.view" },
  ]},
  { title: "AKUNTANSI", links: [
    { label: "Daftar Akun", href: "/daftar-akun", icon: "≣", permission: "akun.view" },
    { label: "Setting Perkiraan", href: "/perkiraan", icon: "⚙", permission: "perkiraan.view" },
  ]},
  { title: "PENGATURAN", links: [
    { label: "Pengguna", href: "/pengguna", icon: "♙", permission: "user.view" },
    { label: "Role & Hak Akses", href: "/role", icon: "▤", permission: "role.view" },
    { label: "Data Perusahaan", href: "/perusahaan", icon: "▣", permission: "perusahaan.view" },
    { label: "Nomor Transaksi", href: "/nomor", icon: "№", permission: "nomor.view" },
  ]},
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
      <aside className="ipos-sidebar">
        <Link href="/" className="ipos-brand">
          <span className="ipos-brand-mark"><Building2 size={18} strokeWidth={2.2} /></span>
          <span>iPos <b>Web</b></span>
        </Link>
        <nav className="ipos-nav">
          <SidebarNav groups={groups} active={active} />
        </nav>
        <div className="ipos-sidebar-footer">
          <div className="ipos-avatar">{user.username.slice(0, 1).toUpperCase()}</div>
          <div className="ipos-user-meta"><strong>{user.username}</strong><span>{user.role.name}</span></div>
        </div>
      </aside>
      <div className="ipos-main">
        <header className="ipos-topbar">
          <div className="ipos-breadcrumb">iPos Web <span>/</span> {branch.name}</div>
          <div className="ipos-topbar-right">
            <span className="ipos-branch-pill"><Building2 size={13} style={{display:"inline",verticalAlign:"-2px",marginRight:6}} />{branch.name}</span>
            <span className="ipos-online"><i /> Online</span>
          </div>
        </header>
        <main className="ipos-content">
          {(title || actions) && <div className="ipos-page-heading">
            <div><h1>{title}</h1>{description && <p>{description}</p>}</div>
            {actions && <div className="ipos-page-actions">{actions}</div>}
          </div>}
          {children}
        </main>
        <footer className="ipos-footer">iPos Web · Sistem Informasi Penjualan & Persediaan</footer>
      </div>
    </div>
  );
}

// pembungkus: pembacaan sesi login harus berada di dalam Suspense
export function AppShell(props: ShellProps) {
  return (
    <Suspense fallback={<div className="p-6">Memuat...</div>}>
      <AppShellInner {...props} />
    </Suspense>
  );
}