// Jurnal manual: dibuat langsung oleh pengguna, dikoreksi dengan jurnal pembalik.
import { Prisma } from "../../generated/prisma/client";
import { FinanceError, isId, pickAccounts, readAmount, readNote, record, type FinanceCtx } from "./finance";
import { postJournal } from "./journal";
import { MAX_ROWS } from "./journal-view";
import { advisoryLock } from "../core/lock";
import { documentDate, readKey } from "../purchase/purchase";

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
    isAdjustment: r.isAdjustment === true,
    lines,
  };
}

/** Simpan jurnal manual. Keseimbangan dan periode diperiksa postJournal. Aman diulang dengan kunci klien yang sama. */
export async function postManual(tx: Tx, ctx: FinanceCtx, input: ManualInput): Promise<{ id: number; number: string }> {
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
    date: documentDate(input.date, branch.timezone),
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
