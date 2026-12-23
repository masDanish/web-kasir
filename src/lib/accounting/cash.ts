// Kas masuk, kas keluar, dan transfer kas (Modul 9). Langsung terposting tanpa draf; kesalahan diperbaiki dengan membatalkan.
// Aturan sementara (belum terverifikasi di iPOS): saldo kas boleh minus; transfer hanya antara akun kas/bank di cabang yang sama.
import { Prisma, type CashType } from "../../generated/prisma/client";
import {
  controlAccounts,
  FinanceError,
  isId,
  pickAccounts,
  readAmount,
  readNote,
  record,
  type FinanceCtx,
} from "./finance";
import { assertPeriodOpen, assertVoidable, postJournal, reverseJournal } from "./journal";
import { advisoryLock } from "../core/lock";
import { nextNumber } from "../core/numbering";
import { inputDate, readKey } from "../purchase/purchase";

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;
type Tx = Prisma.TransactionClient;
export const MAX_CASH_LINES = 40;

export const CASH = {
  IN: { label: "Kas masuk", code: "KASI", refType: "KAS_MASUK" },
  OUT: { label: "Kas keluar", code: "KASO", refType: "KAS_KELUAR" },
  TRANSFER: { label: "Transfer kas", code: "KASTR", refType: "KAS_TRANSFER" },
} as const satisfies Record<CashType, object>;

/** accountId = kas/bank utama; untuk transfer itu asalnya, dan satu-satunya baris adalah tujuannya. */
export type CashInput = {
  clientKey: string;
  date: string;
  accountId: number;
  note: string | null;
  lines: { accountId: number; amount: Dec; note: string | null }[];
};

export function parseCash(raw: unknown, type: CashType): CashInput {
  const r = record(raw);
  if (!isId(r.accountId))
    throw new FinanceError(type === "TRANSFER" ? "Pilih kas atau bank asal." : "Pilih akun kas atau bank.");
  if (typeof r.date !== "string") throw new FinanceError("Tanggal tidak valid.");
  if (!Array.isArray(r.lines) || r.lines.length === 0) throw new FinanceError("Isi minimal satu akun dan jumlahnya.");
  if (r.lines.length > (type === "TRANSFER" ? 1 : MAX_CASH_LINES)) throw new FinanceError("Terlalu banyak baris.");
  const lines = r.lines.map((x: unknown, i) => {
    const l = record(x);
    const where = type === "TRANSFER" ? "" : `Baris ${i + 1}: `;
    if (!isId(l.accountId))
      throw new FinanceError(type === "TRANSFER" ? "Pilih kas atau bank tujuan." : `${where}pilih akun.`);
    const amount = readAmount(l.amount, `${where}jumlah`);
    if (amount.isZero()) throw new FinanceError(`${where}jumlah harus lebih dari 0.`);
    // keterangan per baris ("Dari Dana" / "Untuk Dana" di iPOS); transfer hanya satu baris tanpa keterangan
    return { accountId: l.accountId, amount, note: type === "TRANSFER" ? null : readNote(l.note) };
  });
  const note = readNote(r.note);
  if (type !== "TRANSFER" && !note) throw new FinanceError("Isi keterangan, misalnya bayar listrik bulan Desember.");
  return { clientKey: readKey(r.clientKey), date: r.date, accountId: r.accountId, note, lines };
}

/** Simpan dan posting. Aman diulang dengan kunci klien yang sama. */
export async function postCash(
  tx: Tx,
  ctx: FinanceCtx,
  type: CashType,
  input: CashInput,
  revisedFromId: number | null = null,
): Promise<{ id: number; number: string; total: Dec }> {
  const { branch, userId } = ctx;
  const kind = CASH[type];
  await advisoryLock(tx, `kas:${input.clientKey}`);
  const twin = await tx.cashTransaction.findUnique({ where: { clientKey: input.clientKey } });
  if (twin) {
    if (
      twin.branchId !== branch.id ||
      twin.userId !== userId ||
      twin.type !== type ||
      twin.revisedFromId !== revisedFromId
    )
      throw new FinanceError("Kunci transaksi sudah dipakai, muat ulang halaman.");
    if (twin.status === "VOID")
      throw new FinanceError("Transaksi ini sudah dibatalkan. Muat ulang halaman untuk transaksi baru.");
    return { id: twin.id, number: twin.number, total: twin.total };
  }
  const from = revisedFromId && (await tx.cashTransaction.findUnique({ where: { id: revisedFromId } }));
  const date = inputDate(input.date, branch.timezone, from ? from.date : null);
  await assertPeriodOpen(tx, branch, date);
  const [main, ...others] = await pickAccounts(tx, [input.accountId, ...input.lines.map((l) => l.accountId)]);
  if (!main.isCashBank) throw new FinanceError(`Akun ${main.code} ${main.name} bukan akun kas atau bank.`);
  const control = await controlAccounts(tx, branch.id);
  for (const a of others) {
    const name = `${a.code} ${a.name}`;
    if (a.id === main.id)
      throw new FinanceError(
        type === "TRANSFER" ? "Kas asal dan tujuan harus berbeda." : `Akun ${name} sama dengan akun kasnya.`,
      );
    if (type === "TRANSFER" && !a.isCashBank) throw new FinanceError(`Akun ${name} bukan akun kas atau bank.`);
    if (type !== "TRANSFER" && a.isCashBank)
      throw new FinanceError(`Akun ${name} adalah kas atau bank. Pakai Kas Transfer.`);
    if (control.has(a.id))
      throw new FinanceError(
        `Akun ${name} adalah akun ${control.get(a.id)}; saldonya hanya berubah lewat transaksinya sendiri, bukan lewat kas.`,
      );
  }
  const total = input.lines.reduce((s, l) => s.add(l.amount), new D(0));
  const number = await nextNumber(tx, branch, kind.code, date);
  const doc = await tx.cashTransaction.create({
    data: {
      number,
      type,
      date,
      accountId: main.id,
      total,
      note: input.note,
      branchId: branch.id,
      userId,
      clientKey: input.clientKey,
      revisedFromId,
      lines: { create: input.lines },
    },
    select: { id: true },
  });
  const incoming = type === "IN";
  await postJournal(tx, {
    branch,
    date,
    refType: kind.refType,
    refNo: number,
    note: input.note ?? `${kind.label} ${number}`,
    lines: [
      { accountId: main.id, [incoming ? "debit" : "credit"]: total },
      ...input.lines.map((l) => ({ accountId: l.accountId, [incoming ? "credit" : "debit"]: l.amount })),
    ],
  });
  return { id: doc.id, number, total };
}

export async function voidCash(
  tx: Tx,
  ctx: FinanceCtx,
  type: CashType,
  id: number,
  reason: string,
): Promise<{ number: string }> {
  const { branch, userId } = ctx;
  const kind = CASH[type];
  await advisoryLock(tx, `kasdoc:${id}`);
  const doc = await tx.cashTransaction.findFirst({ where: { id, type, branchId: branch.id } });
  if (!doc) throw new FinanceError(`${kind.label} tidak ditemukan.`);
  if (doc.status !== "POSTED") throw new FinanceError(`${kind.label} ${doc.number} sudah dibatalkan.`);
  await assertVoidable(tx, branch, doc.date);
  const date = new Date();
  await tx.cashTransaction.update({
    where: { id },
    data: { status: "VOID", voidedAt: date, voidedById: userId, voidReason: reason },
  });
  await reverseJournal(tx, {
    branch,
    date,
    refType: kind.refType,
    refNo: doc.number,
    note: `Batal ${doc.number}: ${reason}`,
  });
  return { number: doc.number };
}

/**
 * Edit seperti iPOS: transaksi lama dibatalkan (jurnal dibalik) dan transaksi baru bernomor baru dicatat dengan isi
 * yang sudah diubah, dalam satu transaksi database. Transaksi baru menunjuk transaksi lama lewat `revisedFromId`.
 */
export async function reviseCash(
  tx: Tx,
  ctx: FinanceCtx,
  type: CashType,
  fromId: number,
  input: CashInput,
): Promise<{ id: number; number: string; old: string }> {
  const twin = await tx.cashTransaction.findUnique({ where: { clientKey: input.clientKey } });
  const old = await tx.cashTransaction.findFirst({ where: { id: fromId, type, branchId: ctx.branch.id } });
  if (!old) throw new FinanceError(`${CASH[type].label} yang diubah tidak ditemukan.`);
  if (twin?.revisedFromId === fromId) return { id: twin.id, number: twin.number, old: old.number }; // dikirim ulang
  if (old.status !== "POSTED")
    throw new FinanceError(`${CASH[type].label} ${old.number} sudah dibatalkan atau diubah.`);
  const made = await postCash(tx, ctx, type, input, fromId);
  await voidCash(tx, ctx, type, fromId, `Diubah menjadi ${made.number}`);
  return { id: made.id, number: made.number, old: old.number };
}

/** Saldo semua akun kas dan bank di satu cabang menurut buku besar. */
export async function cashBalances(
  db: Pick<Tx, "account" | "journalLine">,
  branchId: number,
): Promise<{ id: number; code: string; name: string; balance: Dec }[]> {
  const accounts = await db.account.findMany({
    where: { isCashBank: true, isGroup: false, active: true },
    select: { id: true, code: true, name: true },
    orderBy: { code: "asc" },
  });
  const sums = await db.journalLine.groupBy({
    by: ["accountId"],
    where: { accountId: { in: accounts.map((a) => a.id) }, journal: { branchId } },
    _sum: { debit: true, credit: true },
  });
  return accounts.map((a) => {
    const s = sums.find((x) => x.accountId === a.id)?._sum;
    return { ...a, balance: new D(s?.debit ?? 0).sub(s?.credit ?? 0) };
  });
}
