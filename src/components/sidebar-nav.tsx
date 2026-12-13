"use client";

import Link from "next/link";
import { useState } from "react";
import {
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpFromLine,
  BellRing,
  BookOpen,
  Building2,
  ChevronDown,
  ClipboardCheck,
  ClipboardList,
  Clock,
  CalendarCheck,
  CreditCard,
  FileText,
  Hash,
  History,
  ListChecks,
  Package,
  PackageMinus,
  PackagePlus,
  Percent,
  LayoutDashboard,
  MapPin,
  Ruler,
  ScanBarcode,
  Settings,
  Tag,
  Tags,
  Truck,
  Undo2,
  UserCog,
  UserRound,
  Users,
  UsersRound,
  Wallet,
  Warehouse,
  type LucideIcon,
} from "lucide-react";

export type NavLink = { label: string; href: string; icon: string };
export type NavGroup = { title: string; flat?: boolean; links: NavLink[] };

const iconMap: Record<string, LucideIcon> = {
  dashboard: LayoutDashboard,
  supplier: Truck,
  customer: Users,
  sales: UserRound,
  customerGroup: UsersRound,
  region: MapPin,
  warehouse: Warehouse,
  unit: Ruler,
  item: Package,
  promo: Percent,
  category: Tags,
  brand: Tag,
  bank: CreditCard,
  emoney: Wallet,
  account: BookOpen,
  settings: Settings,
  user: UserCog,
  role: UsersRound,
  company: Building2,
  transactionNumber: Hash,
  shift: Clock,
  cashier: ScanBarcode,
  purchaseOrder: ClipboardList,
  purchaseInvoice: FileText,
  purchaseReturn: Undo2,
  priceHistory: History,
  closing: CalendarCheck,
  cashIn: ArrowDownToLine,
  cashOut: ArrowUpFromLine,
  stockIn: PackagePlus,
  stockOut: PackageMinus,
  opname: ClipboardCheck,
  transfer: ArrowLeftRight,
  lowStock: BellRing,
  stockControl: ListChecks,
};

function NavItem({ link, active }: { link: NavLink; active: string }) {
  const Icon = iconMap[link.icon] ?? LayoutDashboard;
  return (
    <Link href={link.href} className={`ipos-nav-link ${active === link.href ? "active" : ""}`}>
      <span className="ipos-nav-icon">
        <Icon size={16} strokeWidth={1.9} />
      </span>
      <span>{link.label}</span>
    </Link>
  );
}

function Group({ group, active }: { group: NavGroup; active: string }) {
  // grup yang berisi halaman aktif terbuka dari awal; AppShell dirender ulang tiap halaman
  const [open, setOpen] = useState(group.links.some((l) => l.href === active));
  const panelId = `nav-${group.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;

  return (
    <section className="ipos-nav-group">
      <button
        type="button"
        className="ipos-nav-heading"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
      >
        <span>{group.title}</span>
        <ChevronDown size={14} className="ipos-nav-chevron" />
      </button>
      <div id={panelId} className="ipos-nav-items" data-open={open}>
        {group.links.map((link) => (
          <NavItem key={link.href} link={link} active={active} />
        ))}
      </div>
    </section>
  );
}

export function SidebarNav({ groups, active }: { groups: NavGroup[]; active: string }) {
  return (
    <>
      {groups.map((group) =>
        group.flat ? (
          <section className="ipos-nav-group" key={group.title}>
            {group.links.map((link) => (
              <NavItem key={link.href} link={link} active={active} />
            ))}
          </section>
        ) : (
          <Group key={group.title} group={group} active={active} />
        ),
      )}
    </>
  );
}
