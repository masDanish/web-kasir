// Pelunasan hutang dan piutang (Modul 9). Satu pembayaran bisa melunasi banyak faktur di cabang yang sama.
// Aturan sementara (belum terverifikasi di iPOS): potongan diisi per faktur, satu cara bayar, dan tanpa kelebihan bayar.
// BG dan cek (GIRO, mengikuti iPOS): sisa tagihan langsung berkurang, tetapi jurnalnya baru dibuat saat cair (clearGiro).
// Pembatalan = pembayaran berlawanan arah yang menunjuk pelunasan asal, jadi rumus sisa tagihan tidak berubah.
import { Prisma } from "../../generated/prisma/client";
import { FinanceError, isId, readAmount, readNote, record, type FinanceCtx } from "./finance";
import {
  assertPeriodOpen,
  assertVoidable,
  mappedAccounts,
  postJournal,
  reverseJournal,
  type JournalLineInput,
} from "./journal";
import { advisoryLock } from "../core/lock";
import { nextNumber } from "../core/numbering";
import { localDate } from "../core/dates";
import {
  BANK_METHODS,
  documentDate,
  lockDocument,
  moneyAccount,
  parseMoneyInput,
  readKey,
  type MoneyInput,
  type MoneyMethod,
} from "../purchase/purchase";
import { payableFrom, payableSelect } from "../purchase/purchase-invoice";
import { paymentAccounts } from "../sales/sale-goods";

const D = Prisma.Decimal;
const sql = Prisma.sql;
type Dec = Prisma.Decimal;
type Tx = Prisma.TransactionClient;
const zero = new D(0);
export const MAX_BILLS = 200;

export type Side = "hutang" | "piutang";
const SIDES = {
  hutang: {
    label: "Pembayaran hutang",
    party: "Supplier",
    partyKey: "supplierId",
    direction: "OUT",
    types: ["PURCHASE", "OPENING_PAYABLE"],
    code: "BH",
    refType: "BAYAR_HUTANG",
    debtKey: "BELI_KREDIT",
    discountKey: "HU_POT",
    methods: ["CASH", "TRANSFER", "GIRO"],
  },
  piutang: {
    label: "Pembayaran piutang",
    party: "Pelanggan",
    partyKey: "customerId",
    direction: "IN",
    types: ["SALE", "OPENING_RECEIVABLE"],
    code: "BP",
    refType: "BAYAR_PIUTANG",
    debtKey: "JUAL_KREDIT",
    discountKey: "PI_POT",
    methods: ["CASH", ...BANK_METHODS, "GIRO"],
  },
} as const satisfies Record<Side, { methods: readonly MoneyMethod[]; [k: string]: unknown }>;
/** Kode jenis pembayaran di buku besar, untuk mencari jurnalnya. */
export const settlementRef = (side: Side) => SIDES[side].refType;

export type SettlementInput = {
  clientKey: string;
  partyId: number;
  date: string;
  note: string | null;
  money: MoneyInput; // jumlahnya selalu sama dengan jumlah semua baris
  lines: { documentId: number; amount: Dec; discount: Dec }[];
};

/** Periksa isian browser. Jumlah uang dihitung dari baris dan harus sama dengan yang dilihat pengguna. */
export function parseSettlement(raw: unknown, side: Side): SettlementInput {
  const r = record(raw);
  if (!isId(r.partyId)) throw new FinanceError(`Pilih ${SIDES[side].party.toLowerCase()}.`);
  if (typeof r.date !== "string") throw new FinanceError("Tanggal tidak valid.");
  if (!Array.isArray(r.lines) || r.lines.length === 0) throw new FinanceError("Isi jumlah bayar minimal satu faktur.");
  if (r.lines.length > MAX_BILLS) throw new FinanceError(`Maksimal ${MAX_BILLS} faktur per pembayaran.`);
  const lines = r.lines.map((x: unknown, i) => {
    const l = record(x);
    if (!isId(l.documentId)) throw new FinanceError(`Baris ${i + 1}: faktur tidak valid.`);
    const line = {
      documentId: l.documentId,
      amount: readAmount(l.amount, `Baris ${i + 1}: jumlah bayar`),
      discount: readAmount(l.discount || "0", `Baris ${i + 1}: potongan`),
    };
    if (line.amount.add(line.discount).isZero())
      throw new FinanceError(`Baris ${i + 1}: jumlah bayar harus lebih dari 0.`);
    return line;
  });
  if (new Set(lines.map((l) => l.documentId)).size !== lines.length)
    throw new FinanceError("Ada faktur yang sama dua kali.");
  // akun kas pilihan (Kode Akun di iPOS) hanya untuk pembayaran hutang; piutang memakai akun cara bayarnya
  const money = parseMoneyInput(r.money, SIDES[side].methods, { cashAccount: side === "hutang" });
  if (money.method === "GIRO" && !money.reference) throw new FinanceError("Isi nomor BG atau cek.");
  const total = lines.reduce((s, l) => s.add(l.amount), zero);
  if (!total.eq(money.amount))
    throw new FinanceError("Jumlah uang tidak sama dengan jumlah semua faktur. Muat ulang halaman.");
  return { clientKey: readKey(r.clientKey), partyId: r.partyId, date: r.date, note: readNote(r.note), money, lines };
}

export type OpenBill = {
  id: number;
  number: string;
  externalNo: string | null;
  date: Date;
  dueDate: Date | null;
  partyId: number;
  party: string;
  total: string;
  balance: string;
};

/** Faktur yang masih punya sisa tagihan, jatuh tempo terdekat dulu. Rumus sisanya sama dengan payableFrom, dihitung di database. */
export function openBills(
  db: Pick<Prisma.TransactionClient, "$queryRaw">,
  side: Side,
  f: { branchId: number; partyId?: number; dueBefore?: Date; take: number },
): Promise<OpenBill[]> {
  const s = SIDES[side];
  const party =
    side === "hutang"
      ? { table: sql`"Supplier"`, column: sql`d."supplierId"` }
      : { table: sql`"Customer"`, column: sql`d."customerId"` };
  return db.$queryRaw<OpenBill[]>`
    SELECT * FROM (
      SELECT d."id", d."number", d."externalNo", d."date", d."dueDate", p."id" AS "partyId", p."name" AS "party", d."total"::text AS "total",
        (d."total"
          - COALESCE((SELECT SUM(CASE WHEN y."direction" = ${s.direction}::"PayDirection" THEN a."amount" + a."discount" ELSE -a."amount" - a."discount" END)
              FROM "PaymentAllocation" a JOIN "Payment" y ON y."id" = a."paymentId" WHERE a."documentId" = d."id"), 0)
          - COALESCE((SELECT SUM(u."amount") FROM "DepositUsage" u WHERE u."invoiceDocumentId" = d."id"), 0)
          - COALESCE((SELECT SUM(o."amount") FROM "ReturnOffset" o JOIN "Document" r ON r."id" = o."returnDocumentId" WHERE o."targetDocumentId" = d."id" AND r."status" = 'POSTED'), 0)
        ) AS "left"
      FROM "Document" d JOIN ${party.table} p ON p."id" = ${party.column}
      WHERE d."branchId" = ${f.branchId} AND d."status" = 'POSTED' AND d."type" = ANY(${s.types}::"DocType"[])
        ${f.partyId ? sql`AND ${party.column} = ${f.partyId}` : Prisma.empty}
        ${f.dueBefore ? sql`AND d."dueDate" < ${f.dueBefore.toISOString().replace("Z", "")}::timestamp` : Prisma.empty}
    ) x, LATERAL (SELECT x."left"::text AS "balance") b
    WHERE x."left" > 0 ORDER BY x."dueDate" NULLS LAST, x."id" LIMIT ${f.take}`;
}

export type PostedSettlement = { id: number; number: string; amount: Dec; discount: Dec };

/** Baris jurnal satu pelunasan: hutang atau piutang lunas, uang berpindah, dan potongan. */
async function settlementLines(
  tx: Tx,
  branchId: number,
  side: Side,
  money: MoneyInput,
  amount: Dec,
  discount: Dec,
): Promise<JournalLineInput[]> {
  const s = SIDES[side];
  const account = async <K extends string>(key: K) => (await mappedAccounts(tx, branchId, [key]))[key];
  const debt = await account(s.debtKey);
  const cash =
    side === "hutang"
      ? await moneyAccount(tx, money, () => account("BELI_TUNAI"))
      : (await paymentAccounts(tx, branchId, "JUAL", [money]))[0];
  if (cash === debt)
    throw new FinanceError("Akun kas atau bank sama dengan akun hutang atau piutang. Perbaiki Setting Perkiraan.");
  const out = side === "hutang";
  const lines: JournalLineInput[] = [
    { accountId: debt, [out ? "debit" : "credit"]: amount.add(discount) },
    { accountId: cash, [out ? "credit" : "debit"]: amount },
  ];
  if (discount.gt(0)) lines.push({ accountId: await account(s.discountKey), [out ? "credit" : "debit"]: discount });
  return lines;
}

/** Simpan pelunasan. Aman diulang: kunci klien yang sama mengembalikan pembayaran yang sudah tersimpan. */
export async function postSettlement(
  tx: Tx,
  ctx: FinanceCtx,
  side: Side,
  input: SettlementInput,
): Promise<PostedSettlement> {
  const { branch, userId } = ctx;
  const s = SIDES[side];
  await advisoryLock(tx, `bayar:${input.clientKey}`);
  const twin = await tx.payment.findUnique({
    where: { clientKey: input.clientKey },
    include: { allocations: true, reversedBy: { select: { id: true } } },
  });
  if (twin) {
    if (twin.branchId !== branch.id || twin.userId !== userId || twin[s.partyKey] !== input.partyId)
      throw new FinanceError("Kunci pembayaran sudah dipakai, muat ulang halaman.");
    if (twin.reversedBy)
      throw new FinanceError("Pembayaran ini sudah dibatalkan. Muat ulang halaman untuk pembayaran baru.");
    return {
      id: twin.id,
      number: twin.number,
      amount: twin.amount,
      discount: twin.allocations.reduce((t, a) => t.add(a.discount), zero),
    };
  }

  // urutan kunci tetap (id naik), supaya dua pembayaran yang berbagi faktur tidak saling menunggu
  const lines = [...input.lines].sort((a, b) => a.documentId - b.documentId);
  for (const l of lines) await lockDocument(tx, l.documentId);
  const date = documentDate(input.date, branch.timezone);
  await assertPeriodOpen(tx, branch, date);
  const docs = new Map(
    (
      await tx.document.findMany({
        where: {
          id: { in: lines.map((l) => l.documentId) },
          branchId: branch.id,
          type: { in: [...s.types] },
          [s.partyKey]: input.partyId,
        },
        select: { ...payableSelect, id: true, number: true, date: true },
      })
    ).map((d) => [d.id, d]),
  );
  for (const l of lines) {
    const d = docs.get(l.documentId);
    if (!d)
      throw new FinanceError(
        `Ada faktur yang bukan milik ${s.party.toLowerCase()} atau cabang ini. Muat ulang halaman.`,
      );
    if (d.status !== "POSTED") throw new FinanceError(`Faktur ${d.number} sudah dibatalkan atau belum diposting.`);
    if (localDate(date, branch.timezone) < localDate(d.date, branch.timezone))
      throw new FinanceError(`Tanggal bayar tidak boleh sebelum tanggal faktur ${d.number}.`);
    const { balance } = payableFrom(d, s.direction);
    if (l.amount.add(l.discount).gt(balance))
      throw new FinanceError(`Faktur ${d.number}: bayar dan potongan melebihi sisa tagihan (${balance.toFixed(2)}).`);
  }

  const amount = new D(input.money.amount);
  const discount = lines.reduce((t, l) => t.add(l.discount), zero);
  // akun diperiksa sekarang juga untuk BG, supaya tidak gagal saat cair
  const journal = await settlementLines(tx, branch.id, side, input.money, amount, discount);

  const number = await nextNumber(tx, branch, s.code, date);
  const payment = await tx.payment.create({
    data: {
      number,
      date,
      direction: s.direction,
      method: input.money.method,
      amount,
      bankId: input.money.bankId,
      reference: input.money.reference,
      cashAccountId: input.money.cashAccountId ?? null,
      note: input.note,
      [s.partyKey]: input.partyId,
      branchId: branch.id,
      userId,
      clientKey: input.clientKey,
      allocations: { create: lines.map((l) => ({ documentId: l.documentId, amount: l.amount, discount: l.discount })) },
    },
    select: { id: true },
  });
  if (input.money.method !== "GIRO")
    await postJournal(tx, {
      branch,
      date,
      refType: s.refType,
      refNo: number,
      note: `${s.label} ${number}`,
      lines: journal,
    });
  return { id: payment.id, number, amount, discount };
}

/** Kunci semua faktur sebuah pelunasan, lalu baca isinya. Ditolak bila sudah dibatalkan. */
async function lockSettlement(tx: Tx, branchId: number, side: Side, id: number) {
  const s = SIDES[side];
  const where = {
    id,
    branchId,
    direction: s.direction,
    clientKey: { not: null },
    reversesId: null,
    [s.partyKey]: { not: null },
  } as const;
  const found = await tx.payment.findFirst({
    where,
    select: { allocations: { select: { documentId: true }, orderBy: { documentId: "asc" } } },
  });
  if (!found) throw new FinanceError("Pembayaran tidak ditemukan.");
  for (const a of found.allocations) await lockDocument(tx, a.documentId);
  // dibaca setelah kunci didapat
  const head = await tx.payment.findUniqueOrThrow({
    where: { id },
    include: { allocations: { orderBy: { documentId: "asc" } }, reversedBy: { select: { id: true } } },
  });
  if (head.reversedBy) throw new FinanceError("Pembayaran ini sudah dibatalkan.");
  return head;
}

/** BG atau cek sudah cair: saat inilah hutang atau piutang dan bank dijurnal, bertanggal cair. */
export async function clearGiro(
  tx: Tx,
  ctx: FinanceCtx,
  side: Side,
  id: number,
  day: string,
): Promise<{ number: string }> {
  const { branch, userId } = ctx;
  const s = SIDES[side];
  const head = await lockSettlement(tx, branch.id, side, id);
  if (head.method !== "GIRO") throw new FinanceError("Pembayaran ini bukan BG atau cek.");
  if (head.clearedAt) throw new FinanceError(`BG/Cek ${head.reference} sudah ditandai cair.`);
  const date = documentDate(day, branch.timezone);
  if (localDate(date, branch.timezone) < localDate(head.date, branch.timezone))
    throw new FinanceError("Tanggal cair tidak boleh sebelum tanggal pembayaran.");
  await assertPeriodOpen(tx, branch, date);
  const discount = head.allocations.reduce((t, a) => t.add(a.discount), zero);
  const money: MoneyInput = {
    method: "GIRO",
    amount: head.amount.toFixed(2),
    bankId: head.bankId,
    reference: head.reference,
  };
  const lines = await settlementLines(tx, branch.id, side, money, head.amount, discount);
  await tx.payment.update({ where: { id }, data: { clearedAt: date, clearedById: userId } });
  await postJournal(tx, {
    branch,
    date,
    refType: s.refType,
    refNo: head.number,
    note: `${s.label} ${head.number}, BG/Cek ${head.reference} cair`,
    lines,
  });
  return { number: head.number };
}

/** Batalkan pelunasan: uang kembali, tagihan muncul lagi, dan jurnal dibalik. */
export async function voidSettlement(
  tx: Tx,
  ctx: FinanceCtx,
  side: Side,
  id: number,
  reason: string,
): Promise<{ number: string }> {
  const { branch, userId } = ctx;
  const s = SIDES[side];
  const head = await lockSettlement(tx, branch.id, side, id);
  const waiting = head.method === "GIRO" && head.clearedAt === null; // belum cair = belum ada jurnal
  // BG yang ditolak bank boleh dibatalkan walau bulan pencatatannya sudah ditutup, karena buku besarnya tidak berubah
  if (!waiting) await assertVoidable(tx, branch, head.clearedAt ?? head.date);
  if (side === "piutang") await advisoryLock(tx, `kredit:${head.customerId}`); // piutang muncul lagi, jadi limit kredit ikut berubah
  const date = new Date();
  await tx.payment.create({
    data: {
      number: `${head.number}-V`,
      date,
      direction: s.direction === "IN" ? "OUT" : "IN",
      method: head.method,
      amount: head.amount,
      bankId: head.bankId,
      reference: head.reference,
      cashAccountId: head.cashAccountId,
      note: reason,
      supplierId: head.supplierId,
      customerId: head.customerId,
      branchId: branch.id,
      userId,
      reversesId: id,
      clearedAt: head.clearedAt && date,
      clearedById: head.clearedAt && userId,
      allocations: {
        create: head.allocations.map((a) => ({ documentId: a.documentId, amount: a.amount, discount: a.discount })),
      },
    },
  });
  if (!waiting)
    await reverseJournal(tx, {
      branch,
      date,
      refType: s.refType,
      refNo: head.number,
      note: `Batal ${head.number}: ${reason}`,
    });
  return { number: head.number };
}
