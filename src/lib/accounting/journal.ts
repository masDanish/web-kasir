import { Prisma } from "../../generated/prisma/client";
import { ACCOUNT_KEYS } from "./account-keys";
import { advisoryLock, advisoryLockShared } from "../core/lock";
import { nextNumber } from "../core/numbering";

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;
type Tx = Prisma.TransactionClient;

/** Kesalahan yang aman ditampilkan ke pengguna. */
export class JournalError extends Error {}

export type BranchRef = { id: number; code: string; timezone: string };
export type JournalLineInput = { accountId: number; debit?: Dec | string; credit?: Dec | string };

const round2 = (v: Dec) => v.toDecimalPlaces(2, D.ROUND_HALF_UP);

/** "2026-12" menurut zona waktu cabang. */
export function periodOf(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit" }).formatToParts(date);
  return `${parts.find((p) => p.type === "year")!.value}-${parts.find((p) => p.type === "month")!.value}`;
}

/** Dipegang bersama oleh semua transaksi, dan sendirian oleh proses tutup atau buka periode. */
export const PERIOD_LOCK = "periode";

/**
 * Pegang kunci periode sampai transaksi selesai, lalu periksa periode tanggal ini.
 * Karena kuncinya dipegang, periode tidak bisa ditutup di tengah transaksi. Semua bulan sampai periode terakhir yang ditutup ikut terkunci.
 */
async function periodClosed(tx: Tx, branch: BranchRef, date: Date): Promise<string | null> {
  await advisoryLockShared(tx, PERIOD_LOCK);
  const period = periodOf(date, branch.timezone);
  return (await tx.closedPeriod.findFirst({ where: { period: { gte: period } }, select: { period: true } }))
    ? period
    : null;
}

/** Tolak tanggal yang jatuh di periode yang sudah ditutup. */
export async function assertPeriodOpen(tx: Tx, branch: BranchRef, date: Date): Promise<void> {
  const period = await periodClosed(tx, branch, date);
  if (period) throw new JournalError(`Periode ${period} sudah ditutup.`);
}

/** Dokumen di periode tertutup tidak bisa dibatalkan, walaupun pembatalannya bertanggal hari ini. */
export async function assertVoidable(tx: Tx, branch: BranchRef, date: Date): Promise<void> {
  const period = await periodClosed(tx, branch, date);
  if (period)
    throw new JournalError(
      `Transaksi ini bertanggal di periode ${period} yang sudah ditutup, jadi tidak bisa dibatalkan.`,
    );
}

/** Akun dari Setting Perkiraan cabang. Lempar error yang menyebut kuncinya bila belum diatur. */
export async function mappedAccounts<K extends string>(
  tx: Tx,
  branchId: number,
  keys: readonly K[],
): Promise<Record<K, number>> {
  const rows = await tx.accountMapping.findMany({ where: { branchId, key: { in: [...keys] } } });
  const found = new Map(rows.map((r) => [r.key, r.accountId]));
  const out = {} as Record<K, number>;
  for (const key of keys) {
    const id = found.get(key);
    if (id === undefined) {
      const label = ACCOUNT_KEYS.find((k) => k.key === key);
      const nama = label ? `${label.group}, ${label.label} (${key})` : key;
      throw new JournalError(`Setting Perkiraan "${nama}" belum diatur untuk cabang ini.`);
    }
    out[key] = id;
  }
  return out;
}

export type PostJournalInput = {
  branch: BranchRef;
  date: Date;
  refType: string;
  refNo?: string | null; // null = jurnal manual
  note?: string | null;
  lines: JournalLineInput[];
  userId?: number; // diisi untuk jurnal yang pembuatnya tidak tercatat di dokumen lain
  clientKey?: string; // pemanggil sudah memeriksa kunci ini dan memegang kunci advisory-nya
  isAdjustment?: boolean; // jurnal penyesuaian (hanya jurnal manual)
  allowInactive?: boolean; // tutup tahun harus bisa mengosongkan akun yang sudah dinonaktifkan
};
export type PostJournalResult = { journal: { id: number; number: string } | null; created: boolean };

/** Gabung per akun, bulatkan 2 desimal, buang yang nol. Tidak mengubah angka agar seimbang. */
function normalize(lines: JournalLineInput[]) {
  const net = new Map<number, Dec>();
  for (const l of lines) {
    const debit = round2(new D(l.debit ?? 0));
    const credit = round2(new D(l.credit ?? 0));
    if (debit.isNegative() || credit.isNegative()) throw new JournalError("Debit dan kredit tidak boleh negatif.");
    net.set(l.accountId, (net.get(l.accountId) ?? new D(0)).add(debit).sub(credit));
  }
  const out: { accountId: number; debit: Dec; credit: Dec }[] = [];
  for (const [accountId, v] of net) {
    if (v.isZero()) continue;
    out.push(
      v.isPositive() ? { accountId, debit: v, credit: new D(0) } : { accountId, debit: new D(0), credit: v.neg() },
    );
  }
  return out;
}

/**
 * Buat satu jurnal seimbang di dalam transaksi pemanggil.
 * Aman dipanggil ulang untuk (refType, refNo) yang sama: jurnal lama dikembalikan, created=false.
 * Tanpa baris bernilai: tidak ada jurnal (journal=null).
 */
export async function postJournal(tx: Tx, input: PostJournalInput): Promise<PostJournalResult> {
  const { branch, date, refType } = input;
  const refNo = input.refNo ?? null;

  const lines = normalize(input.lines);
  if (lines.length === 0) return { journal: null, created: false };
  if (lines.length < 2) throw new JournalError("Jurnal minimal berisi dua akun.");

  const totalDebit = lines.reduce((s, l) => s.add(l.debit), new D(0));
  const totalCredit = lines.reduce((s, l) => s.add(l.credit), new D(0));
  if (!totalDebit.eq(totalCredit)) {
    throw new JournalError(`Jurnal tidak seimbang: debit ${totalDebit.toFixed(2)}, kredit ${totalCredit.toFixed(2)}.`);
  }

  if (refNo !== null) {
    await advisoryLock(tx, `journal:${refType}:${refNo}`);
    const existing = await tx.journal.findUnique({
      where: { refType_refNo: { refType, refNo } },
      select: { id: true, number: true, branchId: true },
    });
    if (existing) {
      if (existing.branchId !== branch.id) throw new JournalError("Jurnal dokumen ini milik cabang lain.");
      return { journal: { id: existing.id, number: existing.number }, created: false };
    }
  }

  await assertPeriodOpen(tx, branch, date);

  const accounts = await tx.account.findMany({ where: { id: { in: lines.map((l) => l.accountId) } } });
  const byId = new Map(accounts.map((a) => [a.id, a]));
  for (const l of lines) {
    const a = byId.get(l.accountId);
    if (!a) throw new JournalError(`Akun #${l.accountId} tidak ditemukan.`);
    if (a.isGroup) throw new JournalError(`Akun ${a.code} adalah akun induk, tidak bisa dijurnal.`);
    if (!a.active && !input.allowInactive) throw new JournalError(`Akun ${a.code} nonaktif.`);
  }

  const number = await nextNumber(tx, branch, "JUR", date);
  const journal = await tx.journal.create({
    data: {
      number,
      date,
      refType,
      refNo,
      note: input.note ?? null,
      branchId: branch.id,
      userId: input.userId,
      clientKey: input.clientKey,
      isAdjustment: input.isAdjustment,
      lines: { create: lines.map((l) => ({ accountId: l.accountId, debit: l.debit, credit: l.credit })) },
    },
    select: { id: true, number: true },
  });
  return { journal, created: true };
}

/**
 * Balik jurnal sebuah dokumen (void). Debit dan kredit ditukar, refType menjadi "<refType>_VOID".
 * Aman dipanggil ulang. Dokumen yang dulu tidak punya jurnal (nilai nol): journal=null.
 */
export async function reverseJournal(
  tx: Tx,
  input: { branch: BranchRef; date: Date; refType: string; refNo: string; note?: string | null },
): Promise<PostJournalResult> {
  const { branch, refType, refNo } = input;
  await advisoryLock(tx, `journal:${refType}:${refNo}`);

  const original = await tx.journal.findUnique({
    where: { refType_refNo: { refType, refNo } },
    include: { lines: true, reversedBy: { select: { id: true, number: true } } },
  });
  if (!original) return { journal: null, created: false };
  if (original.branchId !== branch.id) throw new JournalError("Jurnal dokumen ini milik cabang lain.");
  if (original.reversesId !== null) throw new JournalError("Jurnal pembalik tidak bisa dibalik lagi.");
  if (original.reversedBy) return { journal: original.reversedBy, created: false };

  await assertVoidable(tx, branch, original.date);
  await assertPeriodOpen(tx, branch, input.date);

  const number = await nextNumber(tx, branch, "JUR", input.date);
  const journal = await tx.journal.create({
    data: {
      number,
      date: input.date,
      refType: `${refType}_VOID`,
      refNo,
      note: input.note ?? `Pembalik ${original.number}`,
      branchId: branch.id,
      reversesId: original.id,
      isAdjustment: original.isAdjustment,
      lines: { create: original.lines.map((l) => ({ accountId: l.accountId, debit: l.credit, credit: l.debit })) },
    },
    select: { id: true, number: true },
  });
  return { journal, created: true };
}

/**
 * Balik satu jurnal menurut id (untuk jurnal manual). Aman dipanggil ulang.
 * refType pembalik "<refType>_VOID", refNo sama dengan jurnal asal (boleh kosong).
 */
export async function reverseJournalById(
  tx: Tx,
  input: { branch: BranchRef; id: number; date: Date; note?: string | null },
): Promise<PostJournalResult> {
  const { branch } = input;
  await advisoryLock(tx, `journal:id:${input.id}`);
  const head = await tx.journal.findUnique({ where: { id: input.id }, select: { refType: true, refNo: true } });
  if (!head) throw new JournalError("Jurnal tidak ditemukan.");
  // kunci yang sama dengan reverseJournal, agar keduanya tidak membalik jurnal yang sama bersamaan
  if (head.refNo !== null) await advisoryLock(tx, `journal:${head.refType}:${head.refNo}`);

  const original = await tx.journal.findUnique({
    where: { id: input.id },
    include: { lines: true, reversedBy: { select: { id: true, number: true } } },
  });
  if (!original) throw new JournalError("Jurnal tidak ditemukan.");
  if (original.branchId !== branch.id) throw new JournalError("Jurnal ini milik cabang lain.");
  if (original.reversesId !== null) throw new JournalError("Jurnal pembalik tidak bisa dibalik lagi.");
  if (original.reversedBy) return { journal: original.reversedBy, created: false };

  await assertVoidable(tx, branch, original.date);
  await assertPeriodOpen(tx, branch, input.date);
  const number = await nextNumber(tx, branch, "JUR", input.date);
  const journal = await tx.journal.create({
    data: {
      number,
      date: input.date,
      refType: `${original.refType}_VOID`,
      refNo: original.refNo,
      isAdjustment: original.isAdjustment,
      note: input.note ?? `Pembalik ${original.number}`,
      branchId: branch.id,
      reversesId: original.id,
      lines: { create: original.lines.map((l) => ({ accountId: l.accountId, debit: l.credit, credit: l.debit })) },
    },
    select: { id: true, number: true },
  });
  return { journal, created: true };
}
