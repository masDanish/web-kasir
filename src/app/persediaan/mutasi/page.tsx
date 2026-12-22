import Link from "next/link";
import { tanggal } from "@/lib/core/format";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { can, requirePermission } from "@/lib/core/auth";
import { localDate, startOfLocalDay } from "@/lib/core/dates";
import { first } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";
import { addDays } from "@/lib/stock/stock-card";
import { listMutation, totalMutation } from "@/lib/stock/stock-report";
import { jumlah, pageOf, readFilter, ReportView, uang, type ReportSP } from "../report";

const PATH = "/persediaan/mutasi";
const COLUMNS = [
  { header: "Barang" },
  { header: "Satuan" },
  { header: "Awal", num: true },
  { header: "Masuk", num: true },
  { header: "Keluar", num: true },
  { header: "Akhir", num: true },
  { header: "Nilai awal (Rp)", num: true },
  { header: "Nilai masuk (Rp)", num: true },
  { header: "Nilai keluar (Rp)", num: true },
  { header: "Nilai akhir (Rp)", num: true },
];

async function Isi({ searchParams }: { searchParams: ReportSP }) {
  const { user, branch } = await requirePermission("mutasi.view");
  const sp = await searchParams;
  const read = await readFilter(branch.id, sp, true, ["nama", "kode", "nilai"]);
  const today = localDate(new Date(), branch.timezone);
  const start = (v: string) => startOfLocalDay(v, branch.timezone);
  const next = (v: string) => start(addDays(v, 1) ?? "");
  // periode yang tidak sah diganti bulan ini dan pengguna diberi tahu, supaya angkanya tidak disangka milik periode yang diminta
  const asked = { dari: first(sp.dari) || `${today.slice(0, 8)}01`, sampai: first(sp.sampai) || today };
  const valid = start(asked.dari) !== null && start(asked.sampai) !== null && asked.dari <= asked.sampai;
  const { dari, sampai } = valid ? asked : { dari: `${today.slice(0, 8)}01`, sampai: today };
  const period = { from: start(dari)!, toExclusive: next(sampai)! };

  const total = await totalMutation(prisma, read.filter, period);
  const pages = await pageOf(total.n, read);
  const rows = await listMutation(prisma, read.filter, period, pages);
  const card = can(user.role.permissions, "item.view") && !read.print;
  const cardLink = (code: string) =>
    `/kartu-stok?${new URLSearchParams({ item: code, from: dari, to: sampai, ...(read.filter.warehouseId && { wh: String(read.filter.warehouseId) }) })}`;
  return (
    <>
      {!valid && (
        <p className="ipos-danger-text mb-4" role="alert">
          Periode tidak valid, jadi yang ditampilkan bulan ini.
        </p>
      )}
      <ReportView
        path={PATH}
        title="Mutasi Stok"
        read={read}
        query={{ ...read.query, dari, sampai }}
        period={`${tanggal(period.from, branch.timezone)} sampai ${tanggal(start(sampai)!, branch.timezone)}`}
        branch={branch}
        username={user.username}
        total={total.n}
        pages={pages}
        columns={COLUMNS}
        rows={rows.map((r) => ({
          id: r.id,
          cells: [
            <>
              {card ? (
                <Link href={cardLink(r.code)} className="ipos-link">
                  {r.name}
                </Link>
              ) : (
                r.name
              )}
              <small className="ipos-muted block">{r.code}</small>
            </>,
            r.unit,
            jumlah(r.openQty),
            jumlah(r.inQty),
            jumlah(r.outQty),
            <b key="akhir">{jumlah(r.endQty)}</b>,
            uang(r.openValue),
            uang(r.inValue),
            uang(r.outValue),
            <b key="nilai">{uang(r.endValue)}</b>,
          ],
        }))}
        foot={[total.openValue, total.inValue, total.outValue, total.endValue].map(uang)}
        empty="Tidak ada stok dan pergerakan di periode ini."
        note="Transfer antar gudang dan transaksi yang dibatalkan tercatat sebagai masuk dan keluar, sama seperti di kartu stok."
      >
        <label className="ipos-field">
          <span>Dari tanggal</span>
          <input name="dari" type="date" defaultValue={dari} />
        </label>
        <label className="ipos-field">
          <span>Sampai tanggal</span>
          <input name="sampai" type="date" defaultValue={sampai} />
        </label>
      </ReportView>
    </>
  );
}

export default function Page({ searchParams }: { searchParams: ReportSP }) {
  return (
    <AppShell
      active={PATH}
      title="Mutasi Stok"
      description="Stok awal, masuk, keluar, dan akhir tiap barang beserta nilainya untuk satu periode."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
