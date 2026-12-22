import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { requirePermission } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";
import { countLowStock, listLowStock } from "@/lib/stock/stock-report";
import { jumlah, pageOf, readFilter, ReportView, type ReportSP } from "../report";

const PATH = "/persediaan/minimum";
const COLUMNS = [
  { header: "Barang" },
  { header: "Jenis" },
  { header: "Supplier utama" },
  { header: "Rak" },
  { header: "Stok", num: true },
  { header: "Minimum", num: true },
  { header: "Kurang", num: true },
];

async function Isi({ searchParams }: { searchParams: ReportSP }) {
  const { user, branch } = await requirePermission("stokminimum.view");
  const read = await readFilter(branch.id, await searchParams, false, ["nama", "kode", "kurang"]);
  const total = await countLowStock(prisma, read.filter);
  const pages = await pageOf(total, read);
  const rows = await listLowStock(prisma, read.filter, pages);
  return (
    <ReportView
      path={PATH}
      title="Stok di Bawah Minimum"
      read={read}
      query={read.query}
      branch={branch}
      username={user.username}
      total={total}
      pages={pages}
      columns={COLUMNS}
      rows={rows.map((r) => ({
        id: r.id,
        cells: [
          <>
            {r.name}
            <small className="ipos-muted block">{r.code}</small>
          </>,
          r.category ?? "-",
          r.supplier ?? "-",
          r.rack ?? "-",
          `${jumlah(r.stock)} ${r.unit}`,
          jumlah(r.minimum),
          <b key="kurang">
            {jumlah(r.short)} {r.unit}
          </b>,
        ],
      }))}
      empty="Tidak ada barang di bawah stok minimum."
      note={`Batas minimum diatur di data item dan dibandingkan dengan ${read.filter.warehouseId ? "stok gudang yang dipilih" : "jumlah stok semua gudang cabang ini"}. Barang dalam perjalanan tidak dihitung.`}
    />
  );
}

export default function Page({ searchParams }: { searchParams: ReportSP }) {
  return (
    <AppShell
      active={PATH}
      title="Stok Minimum"
      description="Barang yang stoknya sudah di bawah batas minimum dan perlu dipesan."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
