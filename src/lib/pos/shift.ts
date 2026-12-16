// Shift kasir: buka, tutup, dan kas laci. Semua hitungan uang dilakukan di sini, di server.
// Rumus selisih: uang fisik - (modal + tunai bersih penjualan + kas masuk - kas keluar).
import { Prisma, type PayMethod } from "../../generated/prisma/client";
import { advisoryLock } from "../core/lock";
import { PosError } from "./pos-pricing";

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;
type Tx = Prisma.TransactionClient;

export const METHOD_LABEL: Record<PayMethod, string> = {
  CASH: "Tunai",
  TRANSFER: "Transfer",
  DEBIT_CARD: "Kartu debit",
  CREDIT_CARD: "Kartu kredit",
  QRIS: "QRIS",
  EMONEY: "E-Money",
  DEPOSIT: "Deposit",
  POINT: "Poin",
  GIRO: "BG/Cek",
};

/** Cara bayar dan banknya; BG atau cek yang belum cair diberi tanda. */
export const methodText = (p: {
  method: PayMethod;
  clearedAt: Date | null;
  bank: { name: string } | null;
  eMoney?: { name: string } | null;
}) =>
  [METHOD_LABEL[p.method], p.bank?.name ?? p.eMoney?.name, p.method === "GIRO" && !p.clearedAt && "(belum cair)"]
    .filter(Boolean)
    .join(" ");

/** Baca uang dari formulir: hanya angka, tanpa pemisah ribuan, maksimal 2 desimal. */
export function readMoney(raw: unknown, label: string, opts: { allowZero?: boolean } = {}): Dec {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text) throw new PosError(`${label} wajib diisi.`);
  if (!/^\d{1,13}(\.\d{1,2})?$/.test(text))
    throw new PosError(`${label} harus berupa angka tanpa pemisah ribuan, contoh 150000.`);
  const v = new D(text);
  if (v.isZero() && !opts.allowZero) throw new PosError(`${label} harus lebih dari 0.`);
  return v;
}

export function findOpenShift(db: Pick<Tx, "cashierShift">, branchId: number, userId: number) {
  return db.cashierShift.findFirst({ where: { branchId, userId, closedAt: null } });
}

/**
 * Ambil shift terbuka milik kasir dan kunci barisnya sampai transaksi selesai.
 * SHARE: untuk menjual (boleh bersamaan, tetapi shift tidak bisa ditutup di tengahnya).
 * UPDATE: untuk menutup shift dan kas laci.
 */
export async function lockOpenShift(
  tx: Tx,
  branchId: number,
  userId: number,
  mode: "SHARE" | "UPDATE",
): Promise<{ id: number }> {
  const lock = mode === "SHARE" ? Prisma.sql`FOR SHARE` : Prisma.sql`FOR UPDATE`;
  const rows = await tx.$queryRaw<{ id: number }[]>`
    SELECT "id" FROM "CashierShift"
    WHERE "branchId" = ${branchId} AND "userId" = ${userId} AND "closedAt" IS NULL
    ORDER BY "id" LIMIT 1 ${lock}`;
  if (rows.length === 0) throw new PosError("Belum ada shift yang terbuka. Buka shift lebih dulu.");
  return rows[0];
}

/** Buka shift. Satu kasir hanya boleh punya satu shift terbuka per cabang, juga bila diminta bersamaan. */
export async function openShift(tx: Tx, input: { branchId: number; userId: number; openingCash: Dec }) {
  await advisoryLock(tx, `shift:${input.branchId}:${input.userId}`);
  if (await findOpenShift(tx, input.branchId, input.userId))
    throw new PosError("Anda masih punya shift yang terbuka di cabang ini.");
  return tx.cashierShift.create({ data: input });
}

export type ShiftSummary = {
  openingCash: Dec;
  cashSales: Dec; // tunai masuk dikurangi tunai keluar (pembatalan), sudah tanpa kembalian
  drawerIn: Dec;
  drawerOut: Dec; // positif
  expectedCash: Dec;
  nonCash: { method: PayMethod; amount: Dec }[];
  posted: number;
  voided: number;
  held: number;
};

export async function shiftSummary(db: Tx, shiftId: number): Promise<ShiftSummary> {
  const zero = new D(0);
  const shift = await db.cashierShift.findUniqueOrThrow({ where: { id: shiftId } });
  const payments = await db.payment.groupBy({
    by: ["method", "direction"],
    where: { shiftId },
    _sum: { amount: true },
  });
  const net = new Map<PayMethod, Dec>();
  for (const p of payments) {
    const v = p._sum.amount ?? zero;
    net.set(p.method, (net.get(p.method) ?? zero).add(p.direction === "IN" ? v : v.neg()));
  }
  const masuk = await db.cashDrawerEntry.aggregate({ where: { shiftId, amount: { gt: 0 } }, _sum: { amount: true } });
  const keluar = await db.cashDrawerEntry.aggregate({ where: { shiftId, amount: { lt: 0 } }, _sum: { amount: true } });
  const docs = await db.document.groupBy({
    by: ["status"],
    where: { shiftId, type: "POS_SALE" },
    _count: { _all: true },
  });
  const count = (s: string) => docs.find((d) => d.status === s)?._count._all ?? 0;

  const cashSales = net.get("CASH") ?? zero;
  const drawerIn = masuk._sum.amount ?? zero;
  const drawerOut = (keluar._sum.amount ?? zero).neg();
  return {
    openingCash: shift.openingCash,
    cashSales,
    drawerIn,
    drawerOut,
    expectedCash: shift.openingCash.add(cashSales).add(drawerIn).sub(drawerOut),
    nonCash: [...net].filter(([m]) => m !== "CASH").map(([method, amount]) => ({ method, amount })),
    posted: count("POSTED"),
    voided: count("VOID"),
    held: count("DRAFT"),
  };
}

/** Kas masuk atau keluar laci di luar penjualan. Kas keluar tidak boleh melebihi kas yang tercatat. */
export async function addDrawerEntry(
  tx: Tx,
  input: {
    branchId: number;
    userId: number;
    kind: "IN" | "OUT";
    amount: Dec;
    takenBy: string | null;
    note: string | null;
  },
) {
  const shift = await lockOpenShift(tx, input.branchId, input.userId, "UPDATE");
  if (!input.amount.gt(0)) throw new PosError("Jumlah kas harus lebih dari 0.");
  if (input.kind === "OUT") {
    const { expectedCash } = await shiftSummary(tx, shift.id);
    if (input.amount.gt(expectedCash)) throw new PosError("Kas keluar melebihi uang yang tercatat di laci.");
  }
  return tx.cashDrawerEntry.create({
    data: {
      shiftId: shift.id,
      amount: input.kind === "IN" ? input.amount : input.amount.neg(),
      takenBy: input.takenBy,
      note: input.note,
    },
  });
}

/** Tutup shift: kas seharusnya dihitung server dan disimpan bersama uang fisik. */
export async function closeShift(
  tx: Tx,
  input: { branchId: number; userId: number; closingCash: Dec; note: string | null },
) {
  const shift = await lockOpenShift(tx, input.branchId, input.userId, "UPDATE");
  const s = await shiftSummary(tx, shift.id);
  if (s.held > 0) throw new PosError(`Masih ada ${s.held} transaksi ditahan. Selesaikan atau hapus lebih dulu.`);
  const closed = await tx.cashierShift.update({
    where: { id: shift.id },
    data: {
      closedAt: new Date(),
      closingCash: input.closingCash,
      expectedCash: s.expectedCash,
      closingNote: input.note,
    },
  });
  return { shift: closed, difference: input.closingCash.sub(s.expectedCash) };
}
