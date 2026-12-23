import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { requirePermission } from "@/lib/core/auth";
import { first, readParams } from "@/lib/core/paging";
import type { RawParams } from "@/lib/report/context";
import { findReport, kindsOf } from "@/lib/report/registry";
import { runReport } from "@/lib/report/run";
import { ReportView } from "../../view";

type Props = { params: Promise<{ kelompok: string; laporan: string }>; searchParams: Promise<RawParams> };
type Found = NonNullable<ReturnType<typeof findReport>>;

async function Isi({ found: { group, def }, searchParams }: { found: Found; searchParams: Promise<RawParams> }) {
  const { user, branch } = await requirePermission(group.permission);
  const raw = await searchParams;
  const print = first(raw.cetak) === "1";
  const result = await runReport(
    { id: user.id, permissions: user.role.permissions, ledgerAccounts: user.role.ledgerAccounts },
    branch,
    def,
    raw,
    print ? "print" : "screen",
    readParams(raw).page,
  );
  return (
    <ReportView
      path={`/laporan/${group.slug}/${def.slug}`}
      back={{ href: `/laporan/${group.slug}`, label: group.title }}
      def={def}
      kinds={kindsOf(group, def).map((k) => ({
        label: k.kind ?? k.title,
        href: `/laporan/${group.slug}/${k.slug}`,
        current: k === def,
      }))}
      result={result}
      print={print}
      stamp={{ username: user.username, timezone: branch.timezone }}
    />
  );
}

async function Halaman({ params, searchParams }: Props) {
  const { kelompok, laporan } = await params;
  const found = findReport(kelompok, laporan);
  if (!found) notFound();
  return (
    <AppShell active={`/laporan/${found.group.slug}`} title={found.def.title} description={found.def.description}>
      <Suspense fallback={<Skeleton />}>
        <Isi found={found} searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}

// judul halaman bergantung pada alamatnya, jadi params dibaca di dalam Suspense
export default function Page(props: Props) {
  return (
    <Suspense fallback={<Skeleton />}>
      <Halaman {...props} />
    </Suspense>
  );
}
