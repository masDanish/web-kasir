import Link from "next/link";
import { NavIcon } from "@/components/nav-icon";
import { iconOf, NAVIGATION } from "@/components/navigation";
import { Suspense } from "react";
import { Building2, LogOut } from "lucide-react";
import { logout } from "@/app/login/actions";
import { readGeneral } from "@/lib/core/app-settings";
import { requireBranch } from "@/lib/core/auth";
import { limitedBy, menuLimit } from "@/lib/core/limits";
import { FreshPage } from "@/components/fresh-page";
import { LimitsProvider } from "@/components/limits";
import { ViewOptionsProvider } from "@/components/view-options";
import { viewOptionsOf } from "@/lib/core/view-options";
import { MobileNavButton } from "@/components/mobile-nav";
import { QuickFind } from "@/components/quick-find";
import { SidebarNav, type NavGroup } from "@/components/sidebar-nav";
import { UserMenu } from "@/components/user-menu";
import { Skeleton } from "@/components/skeleton";

type ShellProps = {
  children: React.ReactNode;
  active?: string;
  title?: string;
  description?: string;
  actions?: React.ReactNode;
};

async function AppShellInner({ children, active = "/", title, description, actions }: ShellProps) {
  const { user, branch } = await requireBranch();
  const general = await readGeneral();
  const { appName } = general;
  const permissions = user.role.permissions;
  const icon = iconOf(active);
  // halaman tanpa judul sendiri, misalnya halaman cetak, memakai nama menunya
  const heading =
    title ?? NAVIGATION.flatMap((group) => group.links).find((link) => link.href === active)?.label ?? "Dashboard";
  const canSee = (permission?: string) => !permission || permissions.includes("*") || permissions.includes(permission);

  // izin diperiksa di server; ke komponen client hanya dikirim menu yang boleh dilihat
  const groups: NavGroup[] = NAVIGATION.filter((group) => !limitedBy(user.role, menuLimit(group.title)))
    .map((group) => ({
      title: group.title,
      icon: group.icon,
      flat: group.flat,
      links: group.links
        .filter((link) => canSee(link.permission))
        .map(({ label, href, icon }) => ({ label, href, icon })),
    }))
    .filter((group) => group.links.length > 0);

  return (
    <div className="ipos-shell">
      <title>{`${heading} | ${appName}`}</title>
      <aside className="ipos-sidebar" id="ipos-sidebar">
        <Link href="/" className="ipos-brand">
          <span className="ipos-brand-mark">
            <Building2 size={18} strokeWidth={2.2} />
          </span>
          <span className="ipos-brand-name">{appName}</span>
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
              {appName} <span>/</span> {heading}
            </div>
          </div>
          <div className="ipos-topbar-right">
            {canSee("item.view") && <QuickFind />}
            <span className="ipos-branch-pill">
              <Building2 size={13} />
              {branch.name}
            </span>
            <UserMenu username={user.fullName ?? user.username} role={user.role.name}>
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
              <div className="ipos-page-title">
                {icon && (
                  <span className="ipos-page-icon">
                    <NavIcon name={icon} size={21} />
                  </span>
                )}
                <div>
                  <h1>{title}</h1>
                  {description && <p>{description}</p>}
                </div>
              </div>
              {actions && <div className="ipos-page-actions">{actions}</div>}
            </div>
          )}
          <LimitsProvider value={permissions.includes("*") ? [] : user.role.limits}>
            <ViewOptionsProvider value={viewOptionsOf(general)}>
              <FreshPage>{children}</FreshPage>
            </ViewOptionsProvider>
          </LimitsProvider>
        </main>
        <footer className="ipos-footer">{appName} · Sistem Informasi Penjualan & Persediaan</footer>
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
