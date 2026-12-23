import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { requirePermission } from "@/lib/core/auth";
import { extraReports, findGroup } from "@/lib/report/registry";
import type { ReportDef, ReportGroup } from "@/lib/report/types";

type Entry = { title: string; href: string; description: string };

function Daftar({ title, entries }: { title: string; entries: Entry[] }) {
  return (
    <div className="ipos-table-wrap ipos-table-scroll">
      <table className="ipos-table" aria-label={title}>
        <thead>
          <tr>
            <th>{title}</th>
            <th>Jenis laporan dan isinya</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((r) => (
            <tr key={r.href}>
              <td>
                <Link href={r.href} className="ipos-link">
                  {r.title}
                </Link>
              </td>
              <td>{r.description}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

async function Isi({ group }: { group: ReportGroup }) {
  const { user } = await requirePermission(group.permission);
  const can = (p: string) => user.role.permissions.includes("*") || user.role.permissions.includes(p);
  const own = (d: ReportDef) => `/laporan/${group.slug}/${d.slug}`;
  const sections = new Map<string, Entry[]>();
  for (const m of group.menus) {
    if ("href" in m && !can(m.permission)) continue;
    const entry =
      "href" in m
        ? m
        : {
            title: m.title,
            href: own(m.kinds[0]),
            description: m.kinds.length > 1 ? m.kinds.map((k) => k.kind).join(", ") : m.kinds[0].description,
          };
    const section = m.section ?? group.title;
    sections.set(section, [...(sections.get(section) ?? []), entry]);
  }
  const extra = extraReports(group).map((d) => ({ title: d.title, href: own(d), description: d.description }));
  return (
    <section className="ipos-card ipos-card-body flex flex-col gap-6">
      {[...sections].map(([title, entries]) => (
        <Daftar key={title} title={title} entries={entries} />
      ))}
      {extra.length > 0 && (
        <details className="ipos-report-extra">
          <summary>Laporan tambahan ({extra.length}), tidak ada di menu iPOS</summary>
          <Daftar title="Laporan tambahan" entries={extra} />
        </details>
      )}
    </section>
  );
}

async function Halaman({ params }: { params: Promise<{ kelompok: string }> }) {
  const group = findGroup((await params).kelompok);
  if (!group) notFound();
  return (
    <AppShell active={`/laporan/${group.slug}`} title={group.title} description={group.description}>
      <Suspense fallback={<Skeleton />}>
        <Isi group={group} />
      </Suspense>
    </AppShell>
  );
}

// judul halaman bergantung pada alamatnya, jadi params dibaca di dalam Suspense
export default function Page({ params }: { params: Promise<{ kelompok: string }> }) {
  return (
    <Suspense fallback={<Skeleton />}>
      <Halaman params={params} />
    </Suspense>
  );
}
