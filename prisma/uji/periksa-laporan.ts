// Pemeriksaan bersama: laporan dokumen harus sama dengan buku besar untuk periode yang sama. Dipakai uji acak dan uji laporan.
import { Prisma } from "../../src/generated/prisma/client";
import { localDate, startOfLocalDay } from "../../src/lib/core/dates";
import { prisma } from "../../src/lib/core/prisma";
import { orderState } from "../../src/lib/purchase/orders";
import { findReport } from "../../src/lib/report/registry";
import type { ReportCtx, Row } from "../../src/lib/report/types";
import { addDays } from "../../src/lib/stock/stock-card";

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;

export async function konteks(
  branchIds: number[],
  from: string,
  to: string,
  values: Record<string, string> = {},
): Promise<ReportCtx> {
  const branches = await prisma.branch.findMany({ where: { id: { in: branchIds } }, orderBy: { id: "asc" } });
  return {
    branches: branches.map((b) => ({
      ...b,
      from: startOfLocalDay(from, b.timezone)!,
      until: startOfLocalDay(addDays(to, 1)!, b.timezone)!,
    })),
    active: branches[0],
    from,
    to,
    values,
    can: () => true,
  };
}

/** Jalankan laporan: total menurut judul kolom (tanpa " (Rp)"), dan semua barisnya. */
export async function lapor(kelompok: string, slug: string, ctx: ReportCtx) {
  const { def } = findReport(kelompok, slug)!;
  const nama = def.columns.map((c) => c.header.replace(" (Rp)", ""));
  const s = await def.summary(prisma, ctx);
  const rows = await def.rows(prisma, ctx, { skip: 0, take: 100_000 });
  const total = Object.fromEntries((s.totals ?? []).flatMap((t, i) => (t === null ? [] : [[nama[i], new D(t)]])));
  const isi = (r: Row) => Object.fromEntries(r.cells.map((c, i) => [nama[i], c])) as Record<string, string | null>;
  return { n: s.n, total: total as Record<string, Dec>, rows, baris: rows.map(isi) };
}

/** Saldo (debit - kredit) beberapa akun dari jurnal jenis tertentu di periode laporan. Akun diambil dari Setting Perkiraan. */
export async function besar(ctx: ReportCtx, refTypes: string[], keys: string[] | "BANK") {
  let sum = new D(0);
  for (const b of ctx.branches) {
    const bank = await prisma.bank.findMany({ select: { debitAccountId: true, creditAccountId: true } });
    const akun =
      keys === "BANK"
        ? bank.flatMap((x) => [x.debitAccountId, x.creditAccountId]).filter((x) => x !== null)
        : (await prisma.accountMapping.findMany({ where: { branchId: b.id, key: { in: keys } } })).map(
            (m) => m.accountId,
          );
    const r = await prisma.journalLine.aggregate({
      _sum: { debit: true, credit: true },
      where: {
        accountId: { in: akun },
        journal: { branchId: b.id, refType: { in: refTypes }, date: { gte: b.from, lt: b.until } },
      },
    });
    sum = sum.add(r._sum.debit ?? 0).sub(r._sum.credit ?? 0);
  }
  return sum;
}
const berpasangan = (t: string) => [t, `${t}_VOID`];

/** Laporan pembelian dibanding jurnalnya, rincian dibanding rekap, dan pesanan dibanding hitungan layanannya. */
export async function laporanBeliTidakCocok(ctx: ReportCtx): Promise<string[]> {
  const beda: string[] = [];
  const sama = (nama: string, a: Dec, b: Dec) => {
    if (!a.eq(b)) beda.push(`laporan ${nama}: ${a.toFixed(2)}, seharusnya ${b.toFixed(2)}`);
  };
  const faktur = await lapor("pembelian", "pembelian", ctx);
  const PB = berpasangan("PURCHASE");
  sama("pembelian: hutang", faktur.total.Hutang, (await besar(ctx, PB, ["BELI_KREDIT"])).neg());
  sama("pembelian: pajak", faktur.total.Pajak, await besar(ctx, PB, ["BELI_PAJAK"]));
  sama("pembelian: DP", faktur.total.DP, (await besar(ctx, PB, ["PO_DP"])).neg());
  sama(
    "pembelian: dibayar",
    faktur.total.Dibayar,
    (await besar(ctx, PB, ["BELI_TUNAI"])).add(await besar(ctx, PB, "BANK")).neg(),
  );
  sama(
    "pembelian: barang + pajak + biaya = total",
    faktur.total["Nilai barang"].add(faktur.total.Pajak).add(faktur.total["Biaya lain"]),
    faktur.total.Total,
  );
  sama(
    "pembelian: rincian = rekap",
    (await lapor("pembelian", "pembelian-rincian", ctx)).total["Nilai bersih"],
    faktur.total["Nilai barang"],
  );
  const retur = await lapor("pembelian", "retur", ctx);
  const RB = berpasangan("PURCHASE_RETURN");
  sama("retur beli: potong hutang", retur.total["Potong hutang"], await besar(ctx, RB, ["RB_KREDIT"]));
  sama("retur beli: pajak", retur.total.Pajak, (await besar(ctx, RB, ["RB_PAJAK"])).neg());
  sama(
    "retur beli: uang kembali",
    retur.total["Uang kembali"],
    (await besar(ctx, RB, ["RB_TUNAI"])).add(await besar(ctx, RB, "BANK")),
  );
  sama("retur beli: total", retur.total["Potong hutang"].add(retur.total["Uang kembali"]), retur.total.Total);
  sama(
    "retur beli: rincian = rekap",
    (await lapor("pembelian", "retur-rincian", ctx)).total["Nilai bersih"],
    retur.total["Nilai barang"],
  );
  beda.push(...(await pesananTidakCocok("pembelian", ctx)));
  return beda;
}

const STATUS: Record<string, RegExp> = {
  WAITING: /^Belum /,
  PARTIAL: / sebagian$/,
  DONE: /^Selesai$/,
  CLOSED: /^Ditutup$/,
};
export async function pesananTidakCocok(kelompok: "pembelian" | "penjualan", ctx: ReportCtx): Promise<string[]> {
  const beda: string[] = [];
  const r = await lapor(kelompok, "pesanan", ctx);
  const docs = await prisma.document.findMany({
    where: {
      type: kelompok === "pembelian" ? "PURCHASE_ORDER" : "SALES_ORDER",
      status: "POSTED",
      OR: ctx.branches.map((b) => ({ branchId: b.id, date: { gte: b.from, lt: b.until } })),
    },
    include: { lines: true },
  });
  if (docs.length !== r.n) beda.push(`laporan pesanan: ${r.n} baris, seharusnya ${docs.length}`);
  for (const d of docs) {
    const b = r.baris.find((x) => x.Nomor === d.number);
    if (!b || !STATUS[orderState(d)].test(b.Status!))
      beda.push(`pesanan ${d.number}: ${b?.Status} dan ${orderState(d)}`);
  }
  // sisa DP semua pesanan = saldo akun uang muka, selama periode laporannya mencakup semua pesanan
  const akun = kelompok === "pembelian" ? "PO_DP" : "SO_DP";
  const semua = await prisma.journal.findMany({
    where: { branchId: { in: ctx.branches.map((b) => b.id) } },
    select: { refType: true },
    distinct: ["refType"],
  });
  const saldo = await besar(
    ctx,
    semua.map((j) => j.refType),
    [akun],
  );
  if (!r.total["Sisa DP"].eq(kelompok === "pembelian" ? saldo : saldo.neg()))
    beda.push(`laporan pesanan: sisa DP ${r.total["Sisa DP"]}, akun ${saldo}`);
  const rinci = await lapor(kelompok, `pesanan-rincian`, ctx);
  if (!rinci.total["Nilai sisa"].eq(r.total["Nilai sisa"])) beda.push("laporan pesanan: nilai sisa rincian != rekap");
  return beda;
}

/** Bulan ini dan bulan lalu menurut zona waktu cabang, "YYYY-MM-DD". */
export function duaBulan(timezone: string) {
  const ini = localDate(new Date(), timezone);
  const awalIni = `${ini.slice(0, 8)}01`;
  const akhirLalu = addDays(awalIni, -1)!;
  return { ini, awalIni, akhirLalu, awalLalu: `${akhirLalu.slice(0, 8)}01` };
}
