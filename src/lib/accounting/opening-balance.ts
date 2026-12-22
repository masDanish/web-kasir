// Saldo awal perkiraan, hutang, dan piutang (Modul 9). Lawan jurnalnya akun HISTORICAL (historical balancing).
// Aturan sementara (belum terverifikasi di iPOS): saldo persediaan, hutang, piutang, dan uang muka tidak diisi di saldo awal perkiraan,
// karena sudah terbentuk dari saldo awal item, saldo awal hutang, dan saldo awal piutang.
import { Prisma } from "../../generated/prisma/client";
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
import { assertPeriodOpen, assertVoidable, mappedAccounts, postJournal, reverseJournal } from "./journal";
import { termOf } from "../core/app-settings";
import { advisoryLock } from "../core/lock";
import { nextNumber } from "../core/numbering";
import { localDate, startOfLocalDay } from "../core/dates";
import { documentDate, dueDateOf, lockDocument, readKey } from "../purchase/purchase";
import { hasReturnOffset, livePayments } from "../purchase/purchase-invoice";
import type { Side } from "./settlement";

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;
type Tx = Prisma.TransactionClient;
const zero = new D(0);
const REF = "SALDO_AWAL";
const MAX_ACCOUNTS = 1000;

// ---------- saldo awal perkiraan ----------

/** Jurnal saldo awal yang berlaku; tiap cabang paling banyak punya satu. */
export const currentOpening = (db: Pick<Tx, "journal">, branchId: number) =>
  db.journal.findFirst({
    where: { branchId, refType: REF, reversedBy: null },
    include: { lines: true, user: { select: { username: true } } },
  });

/** Akun yang tidak boleh diisi di saldo awal perkiraan beserta alasannya. */
export async function lockedOpeningAccounts(db: Tx, branchId: number): Promise<Map<number, string>> {
  const locked = new Map(
    [...(await controlAccounts(db, branchId))].map(([id, what]) => [id, `saldonya terbentuk dari ${what}`]),
  );
  const balancing = await db.accountMapping.findUnique({ where: { branchId_key: { branchId, key: "HISTORICAL" } } });
  if (balancing) locked.set(balancing.accountId, "terisi otomatis sebagai penyeimbang");
  return locked;
}

/**
 * Saldo akun yang "langsung terhubung dari masing-masing saldo awal" (catatan di layar iPOS): jumlah debit dikurangi
 * kredit dari jurnal Saldo Awal Item, Saldo Awal Hutang, dan Saldo Awal Piutang beserta pembatalannya.
 */
export async function linkedOpeningBalances(
  db: Pick<Tx, "journalLine">,
  branchId: number,
  accountIds: number[],
): Promise<Map<number, Dec>> {
  const refTypes = ["OPENING", "SALDO_HUTANG", "SALDO_PIUTANG"].flatMap((t) => [t, `${t}_VOID`]);
  const sums = await db.journalLine.groupBy({
    by: ["accountId"],
    where: { accountId: { in: accountIds }, journal: { branchId, refType: { in: refTypes } } },
    _sum: { debit: true, credit: true },
  });
  return new Map(sums.map((s) => [s.accountId, new D(s._sum.debit ?? 0).sub(s._sum.credit ?? 0)]));
}

/** Cek Saldo Awal Sebelumnya: saldo awal yang sudah diganti, terbaru lebih dulu. */
export const previousOpenings = (db: Pick<Tx, "journal">, branchId: number) =>
  db.journal.findMany({
    where: { branchId, refType: REF, reversedBy: { isNot: null } },
    select: { id: true, number: true, date: true, user: { select: { username: true } } },
    orderBy: { id: "desc" },
    take: 50,
  });

export type OpeningInput = {
  clientKey: string;
  date: string;
  seen: number | null;
  lines: { accountId: number; debit: Dec; credit: Dec }[];
};
export function parseOpening(raw: unknown): OpeningInput {
  const r = record(raw);
  if (typeof r.date !== "string") throw new FinanceError("Tanggal tidak valid.");
  if (!Array.isArray(r.lines) || r.lines.length > MAX_ACCOUNTS) throw new FinanceError("Daftar akun tidak valid.");
  const lines = r.lines.map((x: unknown) => {
    const l = record(x);
    if (!isId(l.accountId)) throw new FinanceError("Akun tidak valid.");
    const line = {
      accountId: l.accountId,
      debit: readAmount(l.debit || "0", "Debit"),
      credit: readAmount(l.credit || "0", "Kredit"),
    };
    if (line.debit.gt(0) && line.credit.gt(0)) throw new FinanceError("Isi debit atau kredit saja pada satu akun.");
    return line;
  });
  if (new Set(lines.map((l) => l.accountId)).size !== lines.length)
    throw new FinanceError("Ada akun yang diisi dua kali.");
  return {
    clientKey: readKey(r.clientKey),
    date: r.date,
    seen: isId(r.seen) ? r.seen : null,
    lines: lines.filter((l) => !l.debit.add(l.credit).isZero()),
  };
}

/**
 * Simpan saldo awal cabang. Saldo awal yang lama dibalik pada tanggalnya sendiri lalu diganti, jadi tidak pernah ada dua yang berlaku.
 * Selisih debit dan kredit otomatis masuk ke akun HISTORICAL. Tanpa baris = saldo awal dikosongkan.
 */
export async function saveAccountOpening(
  tx: Tx,
  ctx: FinanceCtx,
  input: OpeningInput,
): Promise<{ journalId: number | null; difference: Dec }> {
  const { branch, userId } = ctx;
  await advisoryLock(tx, `saldoawal:${branch.id}`);
  const difference = input.lines.reduce((s, l) => s.add(l.debit).sub(l.credit), zero);
  const twin = await tx.journal.findUnique({
    where: { clientKey: input.clientKey },
    select: { id: true, branchId: true, userId: true },
  });
  if (twin) {
    if (twin.branchId !== branch.id || twin.userId !== userId)
      throw new FinanceError("Kunci dokumen sudah dipakai, muat ulang halaman.");
    return { journalId: twin.id, difference };
  }
  const current = await currentOpening(tx, branch.id);
  if ((current?.id ?? null) !== input.seen)
    throw new FinanceError("Saldo awal baru saja diubah orang lain. Muat ulang halaman, lalu periksa lagi.");
  if (!current && input.lines.length === 0) throw new FinanceError("Belum ada saldo yang diisi.");
  const date = startOfLocalDay(input.date, branch.timezone);
  if (!date) throw new FinanceError("Tanggal tidak valid.");
  if (input.date > localDate(new Date(), branch.timezone))
    throw new FinanceError("Tanggal tidak boleh melewati hari ini.");
  await assertPeriodOpen(tx, branch, date);
  const accounts = await pickAccounts(
    tx,
    input.lines.map((l) => l.accountId),
  );
  const locked = await lockedOpeningAccounts(tx, branch.id);
  for (const a of accounts)
    if (locked.has(a.id)) throw new FinanceError(`Akun ${a.code} ${a.name} tidak diisi di sini: ${locked.get(a.id)}.`);
  if (current)
    await reverseJournal(tx, {
      branch,
      date: current.date,
      refType: REF,
      refNo: current.refNo!,
      note: "Saldo awal diganti",
    });
  const count = await tx.journal.count({ where: { branchId: branch.id, refType: REF } });
  const balancing = difference.isZero()
    ? []
    : [
        {
          accountId: (await mappedAccounts(tx, branch.id, ["HISTORICAL"])).HISTORICAL,
          ...(difference.gt(0) ? { credit: difference } : { debit: difference.neg() }),
        },
      ];
  const r = await postJournal(tx, {
    branch,
    date,
    refType: REF,
    refNo: `${branch.code}-${count + 1}`,
    note: "Saldo awal perkiraan",
    userId,
    clientKey: input.clientKey,
    lines: [...input.lines, ...balancing],
  });
  return { journalId: r.journal?.id ?? null, difference };
}

// ---------- saldo awal hutang dan piutang ----------

export const OPENING_DEBT = {
  hutang: {
    label: "Saldo awal hutang",
    party: "Supplier",
    type: "OPENING_PAYABLE",
    partyKey: "supplierId",
    code: "SAH",
    refType: "SALDO_HUTANG",
    debtKey: "BELI_KREDIT",
  },
  piutang: {
    label: "Saldo awal piutang",
    party: "Pelanggan",
    type: "OPENING_RECEIVABLE",
    partyKey: "customerId",
    code: "SAP",
    refType: "SALDO_PIUTANG",
    debtKey: "JUAL_KREDIT",
  },
} as const satisfies Record<Side, object>;

export type OpeningDebtInput = {
  clientKey: string;
  partyId: number;
  externalNo: string;
  date: string;
  dueDate: string | null;
  total: Dec;
  note: string | null;
};
export function parseOpeningDebt(raw: unknown, side: Side): OpeningDebtInput {
  const r = record(raw);
  if (!isId(r.partyId)) throw new FinanceError(`Pilih ${OPENING_DEBT[side].party.toLowerCase()}.`);
  const externalNo = readNote(r.externalNo, 60);
  if (!externalNo) throw new FinanceError("Isi nomor faktur lama.");
  if (typeof r.date !== "string") throw new FinanceError("Tanggal tidak valid.");
  const total = readAmount(r.total, "Sisa tagihan");
  if (total.isZero()) throw new FinanceError("Sisa tagihan harus lebih dari 0.");
  return {
    clientKey: readKey(r.clientKey),
    partyId: r.partyId,
    externalNo,
    date: r.date,
    dueDate: typeof r.dueDate === "string" && r.dueDate ? r.dueDate : null,
    total,
    note: readNote(r.note),
  };
}

/** Catat satu faktur lama yang belum lunas. Yang diisi hanya sisanya; pelunasannya lewat pembayaran hutang atau piutang biasa. */
export async function postOpeningDebt(
  tx: Tx,
  ctx: FinanceCtx,
  side: Side,
  input: OpeningDebtInput,
): Promise<{ id: number; number: string }> {
  const { branch, userId } = ctx;
  const s = OPENING_DEBT[side];
  // satu kunci per pihak: dua orang tidak bisa mencatat faktur lama yang sama bersamaan; untuk piutang sekaligus kunci limit kredit
  await advisoryLock(tx, side === "piutang" ? `kredit:${input.partyId}` : `saldohutang:${input.partyId}`);
  const twin = await tx.document.findUnique({ where: { clientKey: input.clientKey } });
  if (twin) {
    if (twin.branchId !== branch.id || twin.userId !== userId || twin.type !== s.type)
      throw new FinanceError("Kunci dokumen sudah dipakai, muat ulang halaman.");
    if (twin.status === "VOID")
      throw new FinanceError("Saldo awal ini sudah dibatalkan. Muat ulang halaman untuk mencatat yang baru.");
    return { id: twin.id, number: twin.number };
  }
  const find = { where: { id: input.partyId }, select: { name: true, active: true, creditDays: true } };
  const party = side === "hutang" ? await tx.supplier.findUnique(find) : await tx.customer.findUnique(find);
  if (!party || !party.active) throw new FinanceError(`${s.party} tidak ditemukan atau nonaktif.`);
  const same = await tx.document.findFirst({
    where: {
      branchId: branch.id,
      type: s.type,
      status: "POSTED",
      [s.partyKey]: input.partyId,
      externalNo: { equals: input.externalNo, mode: "insensitive" },
    },
    select: { number: true },
  });
  if (same)
    throw new FinanceError(`Faktur ${input.externalNo} milik ${party.name} sudah dicatat sebagai ${same.number}.`);
  const date = documentDate(input.date, branch.timezone);
  await assertPeriodOpen(tx, branch, date);
  const dueDate = dueDateOf(
    input.dueDate,
    date,
    await termOf(tx, side === "hutang" ? "dueDaysPurchase" : "dueDaysSale", party.creditDays),
    branch.timezone,
  );
  const account = await mappedAccounts(tx, branch.id, [s.debtKey, "HISTORICAL"]);
  if (account[s.debtKey] === account.HISTORICAL)
    throw new FinanceError(
      "Akun penyeimbang (HISTORICAL) sama dengan akun hutang atau piutang. Perbaiki Setting Perkiraan.",
    );
  const number = await nextNumber(tx, branch, s.code, date);
  const doc = await tx.document.create({
    data: {
      number,
      type: s.type,
      status: "POSTED",
      date,
      dueDate,
      [s.partyKey]: input.partyId,
      subtotal: input.total,
      total: input.total,
      externalNo: input.externalNo,
      note: input.note,
      branchId: branch.id,
      userId,
      clientKey: input.clientKey,
    },
    select: { id: true },
  });
  const [debit, credit] =
    side === "hutang" ? [account.HISTORICAL, account[s.debtKey]] : [account[s.debtKey], account.HISTORICAL];
  await postJournal(tx, {
    branch,
    date,
    refType: s.refType,
    refNo: number,
    note: `${s.label} ${number} (${input.externalNo})`,
    lines: [
      { accountId: debit, debit: input.total },
      { accountId: credit, credit: input.total },
    ],
  });
  return { id: doc.id, number };
}

export async function voidOpeningDebt(
  tx: Tx,
  ctx: FinanceCtx,
  side: Side,
  id: number,
  reason: string,
): Promise<{ number: string }> {
  const { branch, userId } = ctx;
  const s = OPENING_DEBT[side];
  await lockDocument(tx, id);
  const doc = await tx.document.findFirst({ where: { id, branchId: branch.id, type: s.type } });
  if (!doc) throw new FinanceError(`${s.label} tidak ditemukan.`);
  if (doc.status !== "POSTED") throw new FinanceError(`${s.label} ${doc.number} sudah dibatalkan.`);
  if ((await livePayments(tx, id)).length > 0)
    throw new FinanceError("Faktur lama ini sudah dibayar. Batalkan pembayarannya lebih dulu.");
  if (await hasReturnOffset(tx, id))
    throw new FinanceError("Hutang faktur lama ini sudah dipotong retur. Batalkan returnya lebih dulu.");
  await assertVoidable(tx, branch, doc.date);
  const date = new Date();
  await tx.document.update({
    where: { id },
    data: { status: "VOID", voidedAt: date, voidedById: userId, voidReason: reason },
  });
  await reverseJournal(tx, {
    branch,
    date,
    refType: s.refType,
    refNo: doc.number,
    note: `Batal ${doc.number}: ${reason}`,
  });
  return { number: doc.number };
}
