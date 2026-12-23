// Poin pelanggan: aturan, saldo, perolehan, pemakaian, dan pembalikannya. Saldo selalu dihitung dari PointMovement, tidak disimpan.
// Aturan sementara (belum terverifikasi di iPOS): 1 poin tiap kelipatan Rp X dari nilai belanja tanpa pajak dan biaya lain, dibulatkan
// ke bawah; bagian yang dibayar poin tidak menghasilkan poin; satu aturan untuk semua cabang; saldo boleh minus karena pembatalan atau
// retur, dan selama minus tidak bisa ditukar. Masa berlaku (2026-12-16, pilihannya dari layar Poin iPOS) dihitung di ledger.ts.
// Aturan yang diubah hanya berlaku untuk transaksi berikutnya.
import { Prisma } from "../../generated/prisma/client";
import { localDate, startOfLocalDay } from "../core/dates";
import { advisoryLock } from "../core/lock";
import { PosError } from "../pos/pos-pricing";
import { pointLedger, type Ledger } from "./ledger";

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;
type Tx = Prisma.TransactionClient;

export const MAX_POINTS = 1_000_000_000;
export class PointError extends PosError {}

export type PointRule = {
  active: boolean; // penjualan menghasilkan poin
  earnPer: string; // Rp belanja untuk 1 poin
  payValue: string; // Rp potongan untuk 1 poin di kasir; "0" = poin tidak bisa dipakai membayar
  validDays?: number; // masa berlaku poin tiap transaksi (hari); 0 = tidak pernah hangus
  earnFrom?: string; // masa pengumpulan dan masa tukar barang, "YYYY-MM-DD"; kosong = tanpa batas
  earnTo?: string;
  redeemFrom?: string;
  redeemTo?: string;
};
export const DEFAULT_POINT_RULE: PointRule = { active: false, earnPer: "0", payValue: "0" };
export const MAX_VALID_DAYS = 3650;

/** Apakah tanggal (YYYY-MM-DD, menurut cabang) berada di dalam masa yang diatur. */
export const inPeriod = (day: string, from?: string, to?: string) => (!from || day >= from) && (!to || day <= to);

/** Waktu hangus poin: awal hari sesudah masa berlakunya habis, menurut zona waktu cabang. */
export function expiryOf(rule: PointRule, date: Date, timezone: string): Date | null {
  if (!rule.validDays) return null;
  return startOfLocalDay(localDate(new Date(date.getTime() + (rule.validDays + 1) * 86_400_000), timezone), timezone);
}
const KEY = "poin";

const optional = <T extends object>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

export function parsePointRule(raw: Record<string, unknown>): PointRule {
  const money = (v: unknown, label: string) => {
    const t = String(v ?? "").trim() || "0";
    if (!/^\d{1,11}(\.\d{1,2})?$/.test(t))
      throw new PointError(`${label} harus berupa angka tanpa pemisah ribuan, contoh 10000.`);
    return new D(t).toString();
  };
  const day = (v: unknown, label: string) => {
    const t = String(v ?? "").trim();
    if (t && (!/^\d{4}-\d{2}-\d{2}$/.test(t) || Number.isNaN(new Date(`${t}T00:00:00Z`).getTime())))
      throw new PointError(`${label}: tanggal tidak valid.`);
    return t || undefined;
  };
  const days = String(raw.validDays ?? "").trim() || "0";
  if (!/^\d{1,4}$/.test(days) || Number(days) > MAX_VALID_DAYS)
    throw new PointError(`Masa berlaku poin 0 sampai ${MAX_VALID_DAYS} hari.`);
  const rule: PointRule = {
    active: raw.active === true || raw.active === "on",
    earnPer: money(raw.earnPer, "Nilai belanja per poin"),
    payValue: money(raw.payValue, "Nilai tukar per poin"),
    ...(Number(days) > 0 && { validDays: Number(days) }),
    ...optional({
      earnFrom: day(raw.earnFrom, "Masa pengumpulan"),
      earnTo: day(raw.earnTo, "Masa pengumpulan"),
      redeemFrom: day(raw.redeemFrom, "Masa tukar"),
      redeemTo: day(raw.redeemTo, "Masa tukar"),
    }),
  };
  if (rule.earnFrom && rule.earnTo && rule.earnFrom > rule.earnTo)
    throw new PointError("Masa pengumpulan: tanggal akhir sebelum tanggal awal.");
  if (rule.redeemFrom && rule.redeemTo && rule.redeemFrom > rule.redeemTo)
    throw new PointError("Masa tukar: tanggal akhir sebelum tanggal awal.");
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

/** Nilai barang yang boleh mendapat poin: setelah semua diskon, tanpa pajak, dan tanpa item "tidak dapat poin". */
export const pointBase = (lines: { noPoints: boolean }[], goods: Dec[]): Dec =>
  lines.reduce((s, l, i) => (l.noPoints ? s : s.add(goods[i])), new D(0));

/** Poin dari nilai belanja. paid/total = bagian yang dibayar poin, tidak ikut dihitung. day = tanggal nota menurut cabang. */
export function earnedPoints(rule: PointRule, p: { base: Dec; total: Dec; paidByPoint?: Dec; day?: string }): number {
  if (!rule.active || !p.base.gt(0) || !p.total.gt(0)) return 0;
  if (p.day && !inPeriod(p.day, rule.earnFrom, rule.earnTo)) return 0;
  const base = p.base.mul(p.total.sub(p.paidByPoint ?? 0)).div(p.total);
  return D.min(base.div(rule.earnPer).floor(), MAX_POINTS).toNumber();
}

type Db = Pick<Tx, "pointMovement">;
const sumOf = async (db: Db, where: Prisma.PointMovementWhereInput) =>
  (await db.pointMovement.aggregate({ where, _sum: { points: true } }))._sum.points ?? 0;

/** Saldo beserta yang hangus dan riwayatnya. upTo = hanya sampai gerakan itu, before = hanya gerakan sebelum waktu itu. */
export async function customerLedger(
  db: Db,
  customerId: number,
  { upTo, before, now = before ?? new Date() }: { upTo?: number; before?: Date; now?: Date } = {},
): Promise<Ledger> {
  const rows = await db.pointMovement.findMany({
    where: { customerId, ...(upTo && { id: { lte: upTo } }), ...(before && { date: { lt: before } }) },
    orderBy: { id: "asc" },
    select: {
      id: true,
      date: true,
      points: true,
      expiresAt: true,
      reversesId: true,
      documentId: true,
      document: { select: { type: true, sourceId: true } },
    },
  });
  return pointLedger(
    rows.map(({ document, ...r }) => ({
      ...r,
      sourceDocumentId: document?.type === "SALES_RETURN" ? document.sourceId : null,
    })),
    now,
  );
}

/** Saldo yang bisa dipakai sekarang. Pelanggan yang poinnya tidak punya masa berlaku cukup dijumlahkan. */
export async function pointBalance(db: Db, customerId: number, now = new Date()): Promise<number> {
  if ((await db.pointMovement.count({ where: { customerId, expiresAt: { not: null } } })) === 0)
    return sumOf(db, { customerId });
  return (await customerLedger(db, customerId, { now })).balance;
}

export async function pointBalances(db: Db, customerIds: number[]): Promise<Map<number, number>> {
  const where = { customerId: { in: customerIds } };
  const rows = await db.pointMovement.groupBy({ by: ["customerId"], where, _sum: { points: true } });
  const balances = new Map(rows.map((r) => [r.customerId, r._sum.points ?? 0]));
  const expiring = await db.pointMovement.findMany({
    where: { ...where, expiresAt: { not: null } },
    distinct: ["customerId"],
    select: { customerId: true },
  });
  for (const { customerId } of expiring) balances.set(customerId, (await customerLedger(db, customerId)).balance);
  return balances;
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
  moves: { type: "EARN" | "PAY" | "REWARD"; points: number; expiresAt?: Date | null }[],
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
  base: Dec; // nilai barang yang mendapat poin
  returnedBase: Dec; // bagian base yang sudah diretur
};

export async function loadSalePoints(db: Tx, documentId: number): Promise<SalePoints> {
  const doc = await db.document.findUniqueOrThrow({
    where: { id: documentId },
    select: {
      total: true,
      points: { where: { reversesId: null } },
      lines: { select: { netTotal: true, item: { select: { noPoints: true } } } },
      allocations: { where: { payment: { method: "POINT", direction: "IN" } }, select: { amount: true } },
      derived: {
        where: { type: "SALES_RETURN", status: "POSTED" },
        select: {
          total: true,
          points: { where: { reversesId: null } },
          lines: { select: { netTotal: true, item: { select: { noPoints: true } } } },
          allocations: { where: { payment: { method: "POINT", direction: "OUT" } }, select: { amount: true } },
        },
      },
    },
  });
  const pts = (rows: { type: string; points: number }[], type: string) =>
    rows.filter((r) => r.type === type).reduce((s, r) => s + r.points, 0);
  const money = (rows: { amount: Dec }[]) => rows.reduce((s, r) => s.add(r.amount), new D(0));
  const back = doc.derived.flatMap((c) => c.points);
  const base = (lines: typeof doc.lines) =>
    pointBase(
      lines.map((l) => l.item),
      lines.map((l) => l.netTotal),
    );
  return {
    earned: pts(doc.points, "EARN"),
    earnedBack: -pts(back, "EARN"),
    spent: -pts(doc.points, "PAY"),
    spentValue: money(doc.allocations),
    spentBack: pts(back, "PAY"),
    total: doc.total,
    returnedTotal: doc.derived.reduce((s, c) => s.add(c.total), new D(0)),
    returnedValue: money(doc.derived.flatMap((c) => c.allocations)),
    base: base(doc.lines),
    returnedBase: base(doc.derived.flatMap((c) => c.lines)),
  };
}

/**
 * Poin yang dibalik sebuah retur. amount = nilai retur ini. Dihitung kumulatif lalu dikurangi retur sebelumnya, jadi meretur habis
 * sedikit demi sedikit selalu mengembalikan tepat semua poin yang dipakai dan mencabut tepat semua poin yang didapat.
 * value = bagian nilai retur yang kembali sebagai poin, bukan uang. amountBase = bagian barang retur ini yang mendapat poin, supaya
 * meretur item tanpa poin tidak mencabut poin.
 */
export function returnPoints(
  s: SalePoints,
  amount: Dec,
  amountBase: Dec = amount,
): { revoke: number; giveBack: number; value: Dec } {
  const until = s.returnedTotal.add(amount);
  const all = until.gte(s.total);
  const share = (v: Dec | number) => new D(v).mul(until).div(s.total);
  // penandaan item bisa berubah sesudah dijual: bila tidak ada lagi barang berpoin, pakai perbandingan total nota
  const [whole, gone] =
    s.base.gt(0) && !s.base.eq(s.total) ? [s.base, s.returnedBase.add(amountBase)] : [s.total, until];
  const kept =
    all || whole.isZero()
      ? 0
      : D.max(new D(s.earned).mul(whole.sub(gone)).div(whole), 0)
          .floor()
          .toNumber();
  const revoke = Math.max(s.earned - kept - s.earnedBack, 0);
  if (s.spent === 0) return { revoke, giveBack: 0, value: new D(0) };
  const valueUntil = all ? s.spentValue : share(s.spentValue).toDecimalPlaces(2, D.ROUND_HALF_UP);
  const value = D.min(D.max(valueUntil.sub(s.returnedValue), 0), amount);
  const back = all ? s.spent : s.returnedValue.add(value).mul(s.spent).div(s.spentValue).floor().toNumber();
  return { revoke, giveBack: Math.max(back - s.spentBack, 0), value };
}
