import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { requirePermission } from "@/lib/core/auth";
import { findGroup } from "@/lib/report/registry";
import type { ReportGroup } from "@/lib/report/types";

async function Daftar({ group }: { group: ReportGroup }) {
  await requirePermission(group.permission);
  return (
    <section className="ipos-card ipos-card-body">
      <div className="ipos-table-wrap ipos-table-scroll">
        <table className="ipos-table" aria-label={group.title}>
          <thead>
            <tr>
              <th>Laporan</th>
              <th>Isi</th>
            </tr>
          </thead>
          <tbody>
            {group.reports.map((r) => (
              <tr key={r.slug}>
                <td>
                  <Link href={`/laporan/${group.slug}/${r.slug}`} className="ipos-link">
                    {r.title}
                  </Link>
                </td>
                <td>{r.description}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

async function Halaman({ params }: { params: Promise<{ kelompok: string }> }) {
  const group = findGroup((await params).kelompok);
  if (!group) notFound();
  return (
    <AppShell active={`/laporan/${group.slug}`} title={group.title} description={group.description}>
      <Suspense fallback={<Skeleton />}>
        <Daftar group={group} />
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
