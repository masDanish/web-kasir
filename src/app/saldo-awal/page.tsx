import Link from "next/link";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { can, requirePermission } from "@/lib/core/auth";
import { localDate, STATUS_LABEL } from "@/lib/core/dates";
import { pageInfo, readParams } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";

type Raw = string | string[] | undefined;
type SP = Promise<{ q?: Raw; page?: Raw }>;

async function Isi({ searchParams }: { searchParams: SP }) {
  const { branch } = await requirePermission("saldoawal.view");
  const { q, page } = readParams(await searchParams);
  const where = {
    type: "OPENING" as const,
    branchId: branch.id,
    ...(q ? { number: { contains: q, mode: "insensitive" as const } } : {}),
  };
  const total = await prisma.stockDocument.count({ where });
  const info = pageInfo(total, page);
  const rows = await prisma.stockDocument.findMany({
    where,
    include: { toWarehouse: true, lines: { select: { qty: true, cost: true } } },
    orderBy: [{ date: "desc" }, { id: "desc" }],
    skip: info.skip,
    take: info.take,
  });

  return (
    <section className="ipos-card">
      <div className="ipos-card-body flex flex-col gap-3">
        <form action="/saldo-awal" method="get" className="flex gap-2">
          <input
            name="q"
            defaultValue={q}
            placeholder="Cari nomor..."
            aria-label="Cari nomor"
            className="rounded border p-2"
          />
          <button className="ipos-btn">Cari</button>
          {q && (
            <Link href="/saldo-awal" className="self-center underline">
              Reset
            </Link>
          )}
        </form>
        <table className="ipos-table">
          <thead>
            <tr>
              <th>Nomor</th>
              <th>Tanggal</th>
              <th>Gudang</th>
              <th>Baris</th>
              <th>Nilai (Rp)</th>
              <th>Status</th>
              <th>Aksi</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={7} className="p-4 text-center">
                  Belum ada dokumen saldo awal.
                </td>
              </tr>
            ) : (
              rows.map((r) => {
                const nilai = r.lines.reduce((s, l) => s + Number(l.qty) * Number(l.cost), 0);
                return (
                  <tr key={r.id}>
                    <td>{r.number}</td>
                    <td>{localDate(r.date, branch.timezone)}</td>
                    <td>{r.toWarehouse ? `${r.toWarehouse.code} - ${r.toWarehouse.name}` : "-"}</td>
                    <td>{r.lines.length}</td>
                    <td>{nilai.toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                    <td>{STATUS_LABEL[r.status] ?? r.status}</td>
                    <td>
                      <Link href={`/saldo-awal/${r.id}`} className="underline">
                        Buka
                      </Link>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
        <p>
          Halaman {info.current} dari {info.pages} ({total} dokumen)
        </p>
        <div className="flex gap-3">
          {info.current > 1 && (
            <Link
              className="underline"
              href={`/saldo-awal?${new URLSearchParams({ ...(q ? { q } : {}), page: String(info.current - 1) })}`}
            >
              Sebelumnya
            </Link>
          )}
          {info.current < info.pages && (
            <Link
              className="underline"
              href={`/saldo-awal?${new URLSearchParams({ ...(q ? { q } : {}), page: String(info.current + 1) })}`}
            >
              Berikutnya
            </Link>
          )}
        </div>
      </div>
    </section>
  );
}

async function NewButton() {
  const { user } = await requirePermission("saldoawal.view");
  if (!can(user.role.permissions, "saldoawal.create")) return null;
  return (
    <Link href="/saldo-awal/baru" className="ipos-btn ipos-btn-primary">
      Saldo awal baru
    </Link>
  );
}

export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <AppShell
      active="/saldo-awal"
      title="Saldo Awal Item"
      description="Stok awal per gudang. Setelah diposting menjadi lapisan pertama HPP FIFO dan dijurnal."
      actions={
        <Suspense fallback={null}>
          <NewButton />
        </Suspense>
      }
    >
      <Suspense fallback={<div className="ipos-card ipos-card-body">Memuat...</div>}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
