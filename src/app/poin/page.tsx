import { Suspense } from "react";
import { Gift } from "lucide-react";
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { DataTable } from "@/components/data-table";
import { DetailLink } from "@/components/list-parts";
import { Skeleton } from "@/components/skeleton";
import { can, requirePermission } from "@/lib/core/auth";
import { pageInfo, readParams, type SP } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";
import { pointBalances, readPointRule } from "@/lib/points/points";
import { poin, ruleText } from "./text";

async function Isi({ searchParams }: { searchParams: SP }) {
  const { user } = await requirePermission("poin.view");
  const { q, page } = readParams(await searchParams);
  const like = { contains: q, mode: "insensitive" as const };
  const where = q ? { OR: [{ code: like }, { name: like }, { phone: like }] } : {};
  const total = await prisma.customer.count({ where });
  const info = await pageInfo(total, page);
  const rows = await prisma.customer.findMany({
    where,
    select: { id: true, code: true, name: true, phone: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    skip: info.skip,
    take: info.take,
  });
  const balances = await pointBalances(
    prisma,
    rows.map((r) => r.id),
  );
  return (
    <DataTable
      basePath="/poin"
      title="Aturan sekarang"
      note={ruleText(await readPointRule(prisma))}
      q={q}
      total={total}
      current={info.current}
      pages={info.pages}
      rows={rows}
      printable={false}
      action={
        can(user.role.permissions, "tukarpoin.create") ? (
          <Link href="/poin/tukar/baru" className="ipos-btn ipos-btn-primary">
            <Gift size={15} /> Tukar poin
          </Link>
        ) : null
      }
      columns={[
        { header: "Kode", cell: (r) => r.code },
        { header: "Pelanggan", cell: (r) => r.name },
        { header: "Telepon", cell: (r) => r.phone ?? "-" },
        {
          header: "Saldo poin",
          className: "num",
          cell: (r) => {
            const b = balances.get(r.id) ?? 0;
            return b < 0 ? <span className="ipos-danger-text">{poin(b)}</span> : poin(b);
          },
        },
        {
          header: "Aksi",
          className: "text-right",
          cell: (r) => <DetailLink href={`/poin/${r.id}`} name={r.name} />,
        },
      ]}
    />
  );
}

export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <AppShell
      active="/poin"
      title="Poin Pelanggan"
      description="Saldo dan riwayat poin tiap pelanggan dari semua cabang."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
