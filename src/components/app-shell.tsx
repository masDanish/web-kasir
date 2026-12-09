import Link from "next/link";
import { requireBranch } from "@/lib/auth";

const navigation: { title: string; links: { label: string; href: string; icon: string; permission?: string }[] }[] = [
  { title: "UTAMA", links: [{ label: "Dashboard", href: "/", icon: "▦" }] },
  { title: "PENGATURAN", links: [
    { label: "Pengguna", href: "/pengguna", icon: "♙", permission: "user.view" },
    { label: "Role & Hak Akses", href: "/role", icon: "▤", permission: "role.view" },
    { label: "Data Perusahaan", href: "/perusahaan", icon: "▣", permission: "perusahaan.view" },
    { label: "Nomor Transaksi", href: "/nomor", icon: "№", permission: "nomor.view" },
  ]},
];

export async function AppShell({
  children,
  active = "/",
  title,
  description,
  actions,
}: {
  children: React.ReactNode;
  active?: string;
  title?: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  const { user, branch } = await requireBranch();
  const permissions = user.role.permissions;
  const canSee = (permission?: string) => !permission || permissions.includes("*") || permissions.includes(permission);

  return (
    <div className="ipos-shell">
      <aside className="ipos-sidebar">
        <Link href="/" className="ipos-brand">
          <span className="ipos-brand-mark">◆</span>
          <span>iPos <b>Web</b></span>
        </Link>
        <nav className="ipos-nav">
          {navigation.map((group) => {
            const links = group.links.filter((link) => canSee(link.permission));
            if (!links.length) return null;
            return <section className="ipos-nav-group" key={group.title}>
              <div className="ipos-nav-heading">{group.title}</div>
              {links.map((link) => <Link
                key={link.href}
                href={link.href}
                className={`ipos-nav-link ${active === link.href ? "active" : ""}`}
              >
                <span className="ipos-nav-icon">{link.icon}</span><span>{link.label}</span>
              </Link>)}

            </section>;
          })}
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
            <span className="ipos-branch-pill">▣ {branch.name}</span>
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
