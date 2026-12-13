"use client";

import Link from "next/link";
import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { NavIcon, type IconName } from "@/components/nav-icon";

export type NavLink = { label: string; href: string; icon: IconName };
export type NavGroup = { title: string; icon?: IconName; flat?: boolean; links: NavLink[] };

function NavItem({ link, active }: { link: NavLink; active: string }) {
  return (
    <Link
      href={link.href}
      className={`ipos-nav-link ${active === link.href ? "active" : ""}`}
      aria-current={active === link.href ? "page" : undefined}
    >
      <span className="ipos-nav-icon">
        <NavIcon name={link.icon} />
      </span>
      <span>{link.label}</span>
    </Link>
  );
}

function Group({ group, active }: { group: NavGroup; active: string }) {
  // grup yang berisi halaman aktif terbuka dari awal; AppShell dirender ulang tiap halaman
  const current = group.links.some((l) => l.href === active);
  const [open, setOpen] = useState(current);
  const panelId = `nav-${group.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;

  return (
    <section className="ipos-nav-group">
      <button
        type="button"
        className="ipos-nav-heading"
        data-current={current || undefined}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
      >
        {group.icon && (
          <span className="ipos-nav-icon">
            <NavIcon name={group.icon} />
          </span>
        )}
        <span className="flex-1">{group.title}</span>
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
