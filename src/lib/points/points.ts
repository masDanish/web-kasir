// Poin pelanggan: aturan, saldo, perolehan, pemakaian, dan pembalikannya. Saldo selalu dihitung dari PointMovement, tidak disimpan.
// Aturan sementara (belum terverifikasi di iPOS): 1 poin tiap kelipatan Rp X dari nilai belanja tanpa pajak dan biaya lain, dibulatkan
// ke bawah; bagian yang dibayar poin tidak menghasilkan poin; satu aturan untuk semua cabang; saldo boleh minus karena pembatalan atau
// retur, dan selama minus tidak bisa ditukar. Aturan yang diubah hanya berlaku untuk transaksi berikutnya.
import { Prisma } from "../../generated/prisma/client";
import { advisoryLock } from "../core/lock";
import { PosError } from "../pos/pos-pricing";

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;
type Tx = Prisma.TransactionClient;

export const MAX_POINTS = 1_000_000_000;
export class PointError extends PosError {}

export type PointRule = {
  active: boolean; // penjualan menghasilkan poin
  earnPer: string; // Rp belanja untuk 1 poin
  payValue: string; // Rp potongan untuk 1 poin di kasir; "0" = poin tidak bisa dipakai membayar
};
export const DEFAULT_POINT_RULE: PointRule = { active: false, earnPer: "0", payValue: "0" };
const KEY = "poin";

export function parsePointRule(raw: Record<string, unknown>): PointRule {
  const money = (v: unknown, label: string) => {
    const t = String(v ?? "").trim() || "0";
    if (!/^\d{1,11}(\.\d{1,2})?$/.test(t))
      throw new PointError(`${label} harus berupa angka tanpa pemisah ribuan, contoh 10000.`);
    return new D(t).toString();
  };
  const rule = {
    active: raw.active === true || raw.active === "on",
    earnPer: money(raw.earnPer, "Nilai belanja per poin"),
    payValue: money(raw.payValue, "Nilai tukar per poin"),
  };
  if (rule.active && rule.earnPer === "0") throw new PointError("Nilai belanja per poin harus lebih dari 0.");
  return rule;
}

export async function readPointRule(db: Pick<Tx, "setting">): Promise<PointRule> {
  const row = await db.setting.findUnique({ where: { key: KEY } });
  return row ? parsePointRule(row.value as Record<string, unknown>) : DEFAULT_POINT_RULE;
}

export async function savePointRule(db: Tx, value: PointRule): Promise<void> {
  await db.setting.upsert({ where: { key: KEY }, update: { value }, create: { key: KEY, value } });
}

/** Poin dari nilai belanja. paid/total = bagian yang dibayar poin, tidak ikut dihitung. */
export function earnedPoints(rule: PointRule, p: { base: Dec; total: Dec; paidByPoint?: Dec }): number {
  if (!rule.active || !p.base.gt(0) || !p.total.gt(0)) return 0;
  const base = p.base.mul(p.total.sub(p.paidByPoint ?? 0)).div(p.total);
  return D.min(base.div(rule.earnPer).floor(), MAX_POINTS).toNumber();
}

export async function pointBalance(db: Pick<Tx, "pointMovement">, customerId: number): Promise<number> {
  return (await db.pointMovement.aggregate({ where: { customerId }, _sum: { points: true } }))._sum.points ?? 0;
}

export async function pointBalances(
  db: Pick<Tx, "pointMovement">,
  customerIds: number[],
): Promise<Map<number, number>> {
  const rows = await db.pointMovement.groupBy({
    by: ["customerId"],
    where: { customerId: { in: customerIds } },
    _sum: { points: true },
  });
  return new Map(rows.map((r) => [r.customerId, r._sum.points ?? 0]));
}

/**
 * Pastikan saldo cukup untuk dipakai. Kunci per pelanggan dipegang sampai transaksi selesai, jadi dua kasir
 * tidak bisa memakai poin yang sama. Diambil sebelum kunci stok dan nomor.
 */
export async function lockPoints(tx: Tx, customerId: number | null, points: number): Promise<void> {
  if (customerId === null) throw new PointError("Tukar poin harus memakai pelanggan terdaftar. Pilih pelanggan dulu.");
  await advisoryLock(tx, `poin:${customerId}`);
  const balance = await pointBalance(tx, customerId);
  if (points > balance)
    throw new PointError(
      `Saldo poin tidak cukup: tersedia ${balance.toLocaleString("id-ID")}, diminta ${points.toLocaleString("id-ID")}.`,
    );
}

export function readPoints(v: unknown, label = "Jumlah poin"): number {
  const n = typeof v === "number" ? v : /^\d{1,10}$/.test(String(v ?? "").trim()) ? Number(v) : NaN;
  if (!Number.isInteger(n) || n < 1 || n > MAX_POINTS)
    throw new PointError(`${label} harus bilangan bulat lebih dari 0.`);
  return n;
}

type Where = { branch: { id: number }; userId: number; date: Date; refNo: string };
export type DocumentRef = { documentId: number } | { stockDocumentId: number };

/** Catat gerakan poin satu dokumen. Nilai 0 dilewati. */
export async function postPoints(
  tx: Tx,
  ctx: Where,
  doc: DocumentRef,
  customerId: number,
  moves: { type: "EARN" | "PAY" | "REWARD"; points: number }[],
): Promise<void> {
  const data = moves
    .filter((m) => m.points !== 0)
    .map((m) => ({
      ...m,
      ...doc,
      customerId,
      refNo: ctx.refNo,
      date: ctx.date,
      branchId: ctx.branch.id,
      userId: ctx.userId,
    }));
  if (data.length > 0) await tx.pointMovement.createMany({ data });
}

/** Balik semua gerakan poin satu dokumen yang dibatalkan. Pemanggil sudah mengunci dokumennya. */
export async function voidPoints(tx: Tx, ctx: Where, doc: DocumentRef): Promise<void> {
  const rows = await tx.pointMovement.findMany({
    where: { ...doc, reversesId: null, reversedBy: null },
    orderBy: { id: "asc" },
  });
  if (rows.length === 0) return;
  await tx.pointMovement.createMany({
    data: rows.map((r) => ({
      ...doc,
      customerId: r.customerId,
      points: -r.points,
      refNo: ctx.refNo,
      date: ctx.date,
      type: r.type,
      branchId: ctx.branch.id,
      userId: ctx.userId,
      reversesId: r.id,
    })),
  });
}

/** Koreksi saldo oleh petugas, misalnya saldo awal. Pengurangan tidak boleh melebihi saldo. Aman dipanggil ulang. */
export async function adjustPoints(
  tx: Tx,
  ctx: { branch: { id: number }; userId: number },
  p: { clientKey: string; customerId: number; points: number; note: string },
): Promise<{ balance: number }> {
  if (!Number.isInteger(p.points) || p.points === 0 || Math.abs(p.points) > MAX_POINTS)
    throw new PointError("Jumlah poin harus bilangan bulat dan tidak boleh 0.");
  if (p.note.length < 3 || p.note.length > 200) throw new PointError("Alasan koreksi wajib diisi, 3 sampai 200 huruf.");
  await advisoryLock(tx, `poin:${p.customerId}`);
  const twin = await tx.pointMovement.findUnique({ where: { clientKey: p.clientKey } });
  if (twin) {
    if (twin.customerId !== p.customerId || twin.points !== p.points)
      throw new PointError("Koreksi ini sudah tersimpan dengan isi berbeda. Muat ulang halaman.");
    return { balance: await pointBalance(tx, p.customerId) };
  }
  const customer = await tx.customer.findUnique({ where: { id: p.customerId }, select: { active: true } });
  if (!customer) throw new PointError("Pelanggan tidak ditemukan.");
  const balance = await pointBalance(tx, p.customerId);
  if (p.points < 0 && balance + p.points < 0)
    throw new PointError(`Saldo poin hanya ${balance.toLocaleString("id-ID")}, tidak bisa dikurangi sebanyak itu.`);
  await tx.pointMovement.create({
    data: {
      customerId: p.customerId,
      points: p.points,
      type: "ADJUST",
      note: p.note,
      clientKey: p.clientKey,
      branchId: ctx.branch.id,
      userId: ctx.userId,
    },
  });
  return { balance: balance + p.points };
}

/** Poin sebuah penjualan dan yang sudah dibalik oleh returnya, bahan untuk menghitung retur berikutnya. */
export type SalePoints = {
  earned: number;
  earnedBack: number;
  spent: number;
  spentValue: Dec; // Rp yang dulu dibayar dengan poin
  spentBack: number;
  total: Dec; // total nota
  returnedTotal: Dec; // total semua retur yang berlaku
  returnedValue: Dec; // bagian retur yang sudah dikembalikan sebagai poin (Rp)
};

export async function loadSalePoints(db: Tx, documentId: number): Promise<SalePoints> {
  const doc = await db.document.findUniqueOrThrow({
    where: { id: documentId },
    select: {
      total: true,
      points: { where: { reversesId: null } },
      allocations: { where: { payment: { method: "POINT", direction: "IN" } }, select: { amount: true } },
      derived: {
        where: { type: "SALES_RETURN", status: "POSTED" },
        select: {
          total: true,
          points: { where: { reversesId: null } },
          allocations: { where: { payment: { method: "POINT", direction: "OUT" } }, select: { amount: true } },
        },
      },
    },
  });
  const pts = (rows: { type: string; points: number }[], type: string) =>
    rows.filter((r) => r.type === type).reduce((s, r) => s + r.points, 0);
  const money = (rows: { amount: Dec }[]) => rows.reduce((s, r) => s.add(r.amount), new D(0));
  const back = doc.derived.flatMap((c) => c.points);
  return {
    earned: pts(doc.points, "EARN"),
    earnedBack: -pts(back, "EARN"),
    spent: -pts(doc.points, "PAY"),
    spentValue: money(doc.allocations),
    spentBack: pts(back, "PAY"),
    total: doc.total,
    returnedTotal: doc.derived.reduce((s, c) => s.add(c.total), new D(0)),
    returnedValue: money(doc.derived.flatMap((c) => c.allocations)),
  };
}

/**
 * Poin yang dibalik sebuah retur. amount = nilai retur ini. Dihitung kumulatif lalu dikurangi retur sebelumnya, jadi meretur habis
 * sedikit demi sedikit selalu mengembalikan tepat semua poin yang dipakai dan mencabut tepat semua poin yang didapat.
 * value = bagian nilai retur yang kembali sebagai poin, bukan uang.
 */
export function returnPoints(s: SalePoints, amount: Dec): { revoke: number; giveBack: number; value: Dec } {
  const until = s.returnedTotal.add(amount);
  const all = until.gte(s.total);
  const share = (v: Dec | number) => new D(v).mul(until).div(s.total);
  const kept = all || s.total.isZero() ? 0 : new D(s.earned).mul(s.total.sub(until)).div(s.total).floor().toNumber();
  const revoke = Math.max(s.earned - kept - s.earnedBack, 0);
  if (s.spent === 0) return { revoke, giveBack: 0, value: new D(0) };
  const valueUntil = all ? s.spentValue : share(s.spentValue).toDecimalPlaces(2, D.ROUND_HALF_UP);
  const value = D.min(D.max(valueUntil.sub(s.returnedValue), 0), amount);
  const back = all ? s.spent : s.returnedValue.add(value).mul(s.spent).div(s.spentValue).floor().toNumber();
  return { revoke, giveBack: Math.max(back - s.spentBack, 0), value };
}
