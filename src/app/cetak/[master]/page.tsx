import { Skeleton } from "@/components/skeleton";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Report } from "@/components/report";
import { requirePermission } from "@/lib/core/auth";
import { readParams, type SP } from "@/lib/core/paging";
import { limitedBy } from "@/lib/core/limits";
import { prisma } from "@/lib/core/prisma";
import { LIMIT, REPORTS } from "./reports";

async function Isi({ params, searchParams }: { params: Promise<{ master: string }>; searchParams: SP }) {
  const { master } = await params;
  // hanya kunci milik sendiri, bukan "constructor" dan sejenisnya
  if (!Object.hasOwn(REPORTS, master)) notFound();
  const def = REPORTS[master];

  const { user, branch } = await requirePermission(`${def.permission}.view`);
  const { q } = readParams(await searchParams);

  // kolom harga pokok dibuang bila role tidak boleh melihatnya
  const cost = master === "item" && limitedBy(user.role, "pokokitem") ? def.header.indexOf("Harga pokok") : -1;
  const keep = <T,>(row: T[]) => (cost < 0 ? row : row.filter((_, i) => i !== cost));
  const all = (await def.load(q, branch.id)).map(keep);
  const truncated = all.length > LIMIT;
  const rows = truncated ? all.slice(0, LIMIT) : all;

  const setting = await prisma.setting.findUnique({ where: { key: "company" } });
  const company = (setting?.value ?? null) as { name?: string; address?: string; phone?: string } | null;
  const stamp = new Intl.DateTimeFormat("id-ID", {
    timeZone: branch.timezone,
    dateStyle: "long",
    timeStyle: "short",
  }).format(new Date());

  return (
    <Report
      company={company}
      branchName={branch.name}
      title={def.title}
      filter={q}
      stamp={stamp}
      user={user.username}
      header={keep(def.header)}
      rows={rows}
      truncated={truncated}
      backHref={`/${master}`}
    />
  );
}

export default function Page({ params, searchParams }: { params: Promise<{ master: string }>; searchParams: SP }) {
  return (
    <AppShell active="">
      <Suspense fallback={<Skeleton />}>
        <Isi params={params} searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
