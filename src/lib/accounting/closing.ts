// Proses bulanan dan tahunan (Modul 9). Periode berlaku untuk SEMUA cabang.
// Aturan sementara (belum terverifikasi di iPOS): bulan ditutup berurutan setelah bulannya lewat; tutup bulan menyimpan saldo stok bulanan;
// Desember ditutup lewat tutup tahun, yang memindahkan laba rugi ke laba ditahan (LABATAHAN); hanya periode terakhir yang bisa dibuka lagi.
import { Prisma } from "../../generated/prisma/client";
import { FinanceError } from "./finance";
import {
  JournalError,
  mappedAccounts,
  PERIOD_LOCK,
  periodOf,
  postJournal,
  reverseJournal,
  type BranchRef,
} from "./journal";
import { advisoryLock } from "../core/lock";
import { startOfLocalDay } from "../core/dates";
import { PROFIT_TYPES } from "./account-types";

const D = Prisma.Decimal;
const sql = Prisma.sql;
type Dec = Prisma.Decimal;
type Tx = Prisma.TransactionClient;
const REF = "TUTUP_TAHUN";
const PERIOD = /^(20\d{2})-(0[1-9]|1[0-2])$/;

export const nextPeriod = (p: string) => {
  const [y, m] = p.split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
};
export const previousPeriod = (p: string) => {
  const [y, m] = p.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
};
export const isYearEnd = (p: string) => p.endsWith("-12");
/** Dua belas bulan tahun buku yang memuat periode berjalan, dengan statusnya. */
export const yearPeriods = (now: string, last: string | null) =>
  Array.from({ length: 12 }, (_, i) => {
    const period = `${now.slice(0, 4)}-${String(i + 1).padStart(2, "0")}`;
    const status =
      last && period <= last ? "Terkunci" : period === now ? "Berjalan" : period < now ? "Terbuka" : "Belum mulai";
    return { period, status };
  });
const at = (d: Date) => sql`${d.toISOString().replace("Z", "")}::timestamp`;
const startOf = (period: string, b: BranchRef) => startOfLocalDay(`${period}-01`, b.timezone)!;
/** Semua cabang, termasuk yang nonaktif: transaksi lamanya tetap ikut ditutup. */
const allBranches = (db: Pick<Tx, "branch">) =>
  db.branch.findMany({
    select: { id: true, code: true, name: true, timezone: true, active: true },
    orderBy: { id: "asc" },
  });
const lastClosed = async (db: Pick<Tx, "closedPeriod">) =>
  (await db.closedPeriod.findFirst({ orderBy: { period: "desc" } }))?.period ?? null;

/** Laba rugi tiap akun sampai akhir tahun, yang belum dipindahkan. Nilai positif = debit (beban). */
async function profitAccounts(db: Pick<Tx, "journalLine">, branch: BranchRef, before: Date) {
  const rows = await db.journalLine.groupBy({
    by: ["accountId"],
    where: { account: { type: { in: [...PROFIT_TYPES] } }, journal: { branchId: branch.id, date: { lt: before } } },
    _sum: { debit: true, credit: true },
  });
  return rows
    .map((r) => ({ accountId: r.accountId, net: new D(r._sum.debit ?? 0).sub(r._sum.credit ?? 0) }))
    .filter((r) => !r.net.isZero());
}

export type BranchCheck = {
  id: number;
  name: string;
  active: boolean;
  profit: Dec;
  drafts: number;
  unbalanced: number;
};
export type ClosingPlan = {
  last: string | null; // periode terakhir yang ditutup
  next: string | null; // periode berikutnya; null bila belum pernah ditutup, pengguna memilih sendiri
  ready: boolean; // bulan berikutnya sudah lewat di semua cabang aktif
};

/** Bulan yang sudah lewat di semua cabang aktif menurut zona waktunya masing-masing. */
const ended = (period: string, branches: { active: boolean; timezone: string }[], now: Date) =>
  branches.filter((b) => b.active).every((b) => period < periodOf(now, b.timezone));

export const periodEnded = async (db: Pick<Tx, "branch">, period: string) =>
  ended(period, await allBranches(db), new Date());

export async function closingPlan(db: Pick<Tx, "closedPeriod" | "branch">): Promise<ClosingPlan> {
  const last = await lastClosed(db);
  const next = last && nextPeriod(last);
  return { last, next, ready: next !== null && ended(next, await allBranches(db), new Date()) };
}

/** Ringkasan tiap cabang sebelum sebuah periode ditutup: draf yang akan terkunci, jurnal tidak seimbang, dan laba rugi yang belum dipindahkan. */
export async function checkPeriod(db: Tx, period: string): Promise<BranchCheck[]> {
  const out: BranchCheck[] = [];
  for (const b of await allBranches(db)) {
    const before = startOf(nextPeriod(period), b);
    const where = { branchId: b.id, status: "DRAFT", date: { lt: before } } as const;
    const [{ n }] = await db.$queryRaw<{ n: number }[]>`
      SELECT COUNT(*)::int AS n FROM (SELECT l."journalId" FROM "JournalLine" l JOIN "Journal" j ON j."id" = l."journalId"
        WHERE j."branchId" = ${b.id} AND j."date" < ${at(before)} GROUP BY l."journalId" HAVING SUM(l."debit") <> SUM(l."credit")) x`;
    out.push({
      id: b.id,
      name: b.name,
      active: b.active,
      unbalanced: n,
      drafts:
        (await db.document.count({ where: { ...where, type: { not: "POS_SALE" } } })) +
        (await db.stockDocument.count({ where })),
      profit: (await profitAccounts(db, b, before)).reduce((s, r) => s.sub(r.net), new D(0)),
    });
  }
  return out;
}

/** Kunci periode sendirian: semua transaksi yang sedang berjalan ditunggu dulu, dan transaksi baru menunggu penutupan selesai. */
async function open(tx: Tx, period: string) {
  if (!PERIOD.test(period)) throw new FinanceError("Periode tidak valid.");
  await advisoryLock(tx, PERIOD_LOCK);
  const branches = await allBranches(tx);
  if (!ended(period, branches, new Date()))
    throw new FinanceError(`Periode ${period} belum lewat di semua cabang, jadi belum bisa ditutup.`);
  const last = await lastClosed(tx);
  if (last && period <= last) throw new FinanceError(`Periode ${period} sudah ditutup.`);
  if (last && period !== nextPeriod(last))
    throw new FinanceError(`Periode harus ditutup berurutan. Berikutnya ${nextPeriod(last)}.`);
  const broken = (await checkPeriod(tx, period)).filter((c) => c.unbalanced > 0);
  if (broken.length > 0)
    throw new FinanceError(
      `Ada jurnal yang tidak seimbang di ${broken.map((c) => c.name).join(", ")}. Periode tidak bisa ditutup.`,
    );
  return { branches, last };
}

/** Simpan saldo stok satu bulan: tiap barang dan gudang, termasuk barang dalam perjalanan. value = nilai stok akhir. */
async function saveStock(tx: Tx, period: string, branches: BranchRef[]) {
  await tx.itemMonthlyBalance.deleteMany({ where: { period } });
  for (const b of branches) {
    const [from, to] = [at(startOf(period, b)), at(startOf(nextPeriod(period), b))];
    await tx.$executeRaw`
      INSERT INTO "ItemMonthlyBalance" ("itemId", "warehouseId", "period", "openingQty", "inQty", "outQty", "closingQty", "value")
      SELECT m."itemId", m."warehouseId", ${period},
        COALESCE(SUM(m."qty") FILTER (WHERE m."date" < ${from}), 0),
        COALESCE(SUM(m."qty") FILTER (WHERE m."date" >= ${from} AND m."qty" >= 0), 0),
        COALESCE(SUM(-m."qty") FILTER (WHERE m."date" >= ${from} AND m."qty" < 0), 0),
        SUM(m."qty"), SUM(m."value")
      FROM "StockMovement" m JOIN "Warehouse" w ON w."id" = m."warehouseId"
      WHERE w."branchId" = ${b.id} AND m."date" < ${to}
      GROUP BY m."itemId", m."warehouseId"`;
  }
}

/** Tutup satu bulan, Januari sampai November. */
export async function closeMonth(tx: Tx, userId: number, period: string): Promise<void> {
  const { branches, last } = await open(tx, period);
  if (isYearEnd(period)) throw new FinanceError("Desember ditutup lewat tutup tahun.");
  if (!last) {
    // laba rugi tahun sebelumnya yang belum dipindahkan tidak boleh terkunci begitu saja
    const year = period.slice(0, 4);
    for (const b of branches) {
      if ((await profitAccounts(tx, b, startOf(`${year}-01`, b))).length > 0)
        throw new FinanceError(
          `${b.name} punya laba rugi sebelum tahun ${year}. Tutup tahun ${Number(year) - 1} lebih dulu.`,
        );
    }
  }
  await saveStock(tx, period, branches);
  await tx.closedPeriod.create({ data: { period, closedById: userId } });
}

/** Tutup tahun: saldo pendapatan, HPP, dan beban tiap cabang dipindahkan ke laba ditahan per detik terakhir tahun itu, lalu Desember dikunci. */
export async function closeYear(tx: Tx, userId: number, year: number): Promise<{ branch: string; profit: Dec }[]> {
  const period = `${year}-12`;
  const { branches } = await open(tx, period);
  const result: { branch: string; profit: Dec }[] = [];
  for (const b of branches) {
    const before = startOf(nextPeriod(period), b);
    const rows = await profitAccounts(tx, b, before);
    if (rows.length === 0) continue;
    const net = rows.reduce((s, r) => s.add(r.net), new D(0));
    const branch = { id: b.id, code: b.code, timezone: b.timezone };
    try {
      const { LABATAHAN } = await mappedAccounts(tx, b.id, ["LABATAHAN"]);
      const target = await tx.account.findUniqueOrThrow({ where: { id: LABATAHAN } });
      if (target.type !== "EQUITY")
        throw new FinanceError(`akun laba ditahan (${target.code} ${target.name}) harus kelompok Modal.`);
      const count = await tx.journal.count({
        where: { branchId: b.id, refType: REF, refNo: { startsWith: `${year}-` } },
      });
      await postJournal(tx, {
        branch,
        date: new Date(before.getTime() - 1000),
        refType: REF,
        refNo: `${year}-${b.code}-${count + 1}`,
        note: `Tutup tahun ${year}: laba rugi ke laba ditahan`,
        userId,
        allowInactive: true,
        lines: [...rows, { accountId: LABATAHAN, net: net.neg() }].map((r) => ({
          accountId: r.accountId,
          ...(r.net.gt(0) ? { credit: r.net } : { debit: r.net.neg() }),
        })),
      });
    } catch (e) {
      if (e instanceof JournalError || e instanceof FinanceError) throw new FinanceError(`${b.name}: ${e.message}`);
      throw e;
    }
    result.push({ branch: b.name, profit: net.neg() });
  }
  await saveStock(tx, period, branches);
  await tx.closedPeriod.create({ data: { period, closedById: userId } });
  return result;
}

/** Buka lagi periode terakhir. Bila itu akhir tahun, jurnal tutup tahunnya dibalik pada tanggal yang sama. */
export async function reopenPeriod(tx: Tx, userId: number, period: string): Promise<void> {
  await advisoryLock(tx, PERIOD_LOCK);
  const last = await lastClosed(tx);
  if (!last) throw new FinanceError("Belum ada periode yang ditutup.");
  if (last !== period) throw new FinanceError(`Hanya periode terakhir (${last}) yang bisa dibuka lagi.`);
  await tx.closedPeriod.delete({ where: { period } });
  await tx.itemMonthlyBalance.deleteMany({ where: { period } });
  if (!isYearEnd(period)) return;
  const journals = await tx.journal.findMany({
    where: { refType: REF, refNo: { startsWith: `${period.slice(0, 4)}-` }, reversedBy: null },
    include: { branch: true },
    orderBy: { branchId: "asc" },
  });
  for (const j of journals) {
    const r = await reverseJournal(tx, {
      branch: { id: j.branch.id, code: j.branch.code, timezone: j.branch.timezone },
      date: j.date,
      refType: REF,
      refNo: j.refNo!,
      note: `Tahun ${period.slice(0, 4)} dibuka lagi`,
    });
    if (r.journal) await tx.journal.update({ where: { id: r.journal.id }, data: { userId } });
  }
}
