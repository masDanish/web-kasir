// Jurnal manual: dibuat langsung oleh pengguna, dikoreksi dengan jurnal pembalik.
import { Prisma } from "../../generated/prisma/client";
import { FinanceError, isId, pickAccounts, readAmount, readNote, record, type FinanceCtx } from "./finance";
import { postJournal, reverseJournalById } from "./journal";
import { MAX_ROWS } from "./journal-view";
import { advisoryLock } from "../core/lock";
import { inputDate, readKey } from "../purchase/purchase";

type Tx = Prisma.TransactionClient;
export type ManualInput = {
  clientKey: string;
  date: string;
  note: string | null;
  isAdjustment: boolean;
  lines: { accountId: number; debit: Prisma.Decimal; credit: Prisma.Decimal }[];
};

export function parseManual(raw: unknown): ManualInput {
  const r = record(raw);
  if (typeof r.date !== "string") throw new FinanceError("Tanggal tidak valid.");
  if (!Array.isArray(r.lines) || r.lines.length < 2) throw new FinanceError("Jurnal minimal berisi dua baris.");
  if (r.lines.length > MAX_ROWS) throw new FinanceError(`Maksimal ${MAX_ROWS} baris per jurnal.`);
  const lines = r.lines.map((x: unknown, i) => {
    const l = record(x);
    const where = `Baris ${i + 1}: `;
    if (!isId(l.accountId)) throw new FinanceError(`${where}pilih akun.`);
    const line = {
      accountId: l.accountId,
      debit: readAmount(l.debit || "0", `${where}debit`),
      credit: readAmount(l.credit || "0", `${where}kredit`),
    };
    if (line.debit.gt(0) === line.credit.gt(0))
      throw new FinanceError(`${where}isi debit atau kredit saja, dan harus lebih dari 0.`);
    return line;
  });
  return {
    clientKey: readKey(r.clientKey),
    date: r.date,
    note: readNote(r.note),
    // Jenis di formulir iPOS: Jurnal atau Penyesuaian
    isAdjustment: r.isAdjustment === true || r.jenis === "Penyesuaian",
    lines,
  };
}

/** Simpan jurnal manual. Keseimbangan dan periode diperiksa postJournal. Aman diulang dengan kunci klien yang sama. */
export async function postManual(
  tx: Tx,
  ctx: FinanceCtx,
  input: ManualInput,
  oldDate: Date | null = null, // tanggal jurnal yang diubah
): Promise<{ id: number; number: string }> {
  const { branch, userId } = ctx;
  await advisoryLock(tx, `jurnal:${input.clientKey}`);
  const twin = await tx.journal.findUnique({
    where: { clientKey: input.clientKey },
    select: { id: true, number: true, branchId: true, userId: true },
  });
  if (twin) {
    if (twin.branchId !== branch.id || twin.userId !== userId)
      throw new FinanceError("Kunci jurnal sudah dipakai, muat ulang halaman.");
    return { id: twin.id, number: twin.number };
  }
  await pickAccounts(
    tx,
    input.lines.map((l) => l.accountId),
  );
  const { journal } = await postJournal(tx, {
    branch,
    date: inputDate(input.date, branch.timezone, oldDate),
    refType: "MANUAL",
    note: input.note,
    isAdjustment: input.isAdjustment,
    lines: input.lines,
    userId,
    clientKey: input.clientKey,
  });
  if (!journal)
    throw new FinanceError("Debit dan kredit di akun yang sama saling menghapus, jadi tidak ada yang dijurnal.");
  return journal;
}

/** Hapus jurnal manual seperti iPOS = dibalik dengan jurnal pembalik bertanggal hari ini. */
export async function deleteManual(
  tx: Tx,
  ctx: FinanceCtx,
  id: number,
  note?: string,
): Promise<{ number: string; created: boolean }> {
  await advisoryLock(tx, `jurnaldoc:${id}`);
  const j = await tx.journal.findFirst({
    where: { id, branchId: ctx.branch.id },
    select: { refType: true, number: true },
  });
  if (!j) throw new FinanceError("Jurnal tidak ditemukan.");
  if (j.refType !== "MANUAL")
    throw new FinanceError("Jurnal dari dokumen tidak dihapus di sini; batalkan dokumen asalnya.");
  const r = await reverseJournalById(tx, { branch: ctx.branch, id, date: new Date(), note });
  if (r.created) await tx.journal.update({ where: { id: r.journal!.id }, data: { userId: ctx.userId } });
  return { number: r.journal!.number, created: r.created };
}

/**
 * Edit jurnal manual seperti iPOS: jurnal baru dengan isi yang sudah diubah dicatat, lalu jurnal lama dibalik dengan
 * keterangan "Diubah menjadi <nomor baru>", dalam satu transaksi database. Aman diulang dengan kunci klien yang sama.
 */
export async function reviseManual(
  tx: Tx,
  ctx: FinanceCtx,
  fromId: number,
  input: ManualInput,
): Promise<{ id: number; number: string; old: string }> {
  await advisoryLock(tx, `jurnaldoc:${fromId}`);
  const old = await tx.journal.findFirst({
    where: { id: fromId, branchId: ctx.branch.id },
    select: { number: true, refType: true, date: true, reversedBy: { select: { id: true } } },
  });
  if (!old) throw new FinanceError("Jurnal yang diubah tidak ditemukan.");
  if (old.refType !== "MANUAL")
    throw new FinanceError("Jurnal dari dokumen tidak diedit di sini; ubah atau batalkan dokumen asalnya.");
  const twin = await tx.journal.findUnique({
    where: { clientKey: input.clientKey },
    select: { id: true, number: true },
  });
  if (old.reversedBy) {
    if (twin) return { ...twin, old: old.number }; // dikirim ulang sesudah berhasil
    throw new FinanceError(`Jurnal ${old.number} sudah dihapus atau diubah.`);
  }
  const made = await postManual(tx, ctx, input, old.date);
  const r = await reverseJournalById(tx, {
    branch: ctx.branch,
    id: fromId,
    date: new Date(),
    note: `Diubah menjadi ${made.number}`,
  });
  await tx.journal.update({ where: { id: r.journal!.id }, data: { userId: ctx.userId } });
  return { ...made, old: old.number };
}
