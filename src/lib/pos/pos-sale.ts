// Simpan nota kasir: dokumen, stok, pembayaran, komisi, dan jurnal dalam SATU transaksi database.
// Pemanggil: prisma.$transaction((tx) => postSale(tx, ...)). Kesalahan apa pun membatalkan semuanya.
import { Prisma, type PayMethod } from "../../generated/prisma/client";
import { postCommission } from "../sales/commission-journal";
import { commissionOf, termsOf } from "../sales/commission";
import { postJournal, type BranchRef, type JournalLineInput } from "../accounting/journal";
import { localDate } from "../core/dates";
import { advisoryLock } from "../core/lock";
import { nextNumber } from "../core/numbering";
import { parseCart, PosError, priceCart, type Cart } from "./pos-pricing";
import { netTotals, type TaxMode } from "../catalog/pricing";
import { issueGoods, paymentAccounts, saleJournalLines, stockNeeds } from "../sales/sale-goods";
import {
  earnedPoints,
  expiryOf,
  pointBase,
  lockPoints,
  postPoints,
  PointError,
  readPointRule,
  readPoints,
} from "../points/points";
import { lockOpenShift, METHOD_LABEL, readMoney } from "./shift";
import { lockStock } from "../stock/stock";

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;
type Tx = Prisma.TransactionClient;

export const MAX_SALES = 4; // sama dengan iPOS
export const POS_METHODS = [
  "CASH",
  "TRANSFER",
  "DEBIT_CARD",
  "CREDIT_CARD",
  "QRIS",
  "EMONEY",
  "POINT",
] as const satisfies readonly PayMethod[];
export type PosMethod = (typeof POS_METHODS)[number];
const BANK_METHODS: readonly PosMethod[] = ["TRANSFER", "DEBIT_CARD", "CREDIT_CARD", "QRIS"];

export type PayInput = {
  method: PosMethod;
  amount: Dec; // CASH: uang yang diterima (boleh lebih); POINT: dihitung server dari jumlah poin; lainnya: nilai yang dibayarkan
  points?: number; // hanya POINT
  bankId: number | null;
  eMoneyId: number | null;
  reference: string | null;
};
export type SaleInput = {
  clientKey: string;
  cart: Cart;
  warehouseId: number;
  sales: number[];
  commissions?: string[]; // searah dengan sales; hanya dipakai sales yang sistem komisinya tidak aktif
  payments: PayInput[];
  expectedTotal: Dec; // total yang dilihat kasir; bila berbeda dengan hitungan server, ditolak
  note: string | null;
};

const isId = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0 && v <= 2147483647;

export function readClientKey(v: unknown): string {
  if (typeof v !== "string" || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v))
    throw new PosError("Kunci transaksi tidak valid, muat ulang halaman.");
  return v;
}

export function readSales(v: unknown): number[] {
  const list = v ?? [];
  if (!Array.isArray(list) || !list.every(isId)) throw new PosError("Data sales tidak valid.");
  if (list.length > MAX_SALES) throw new PosError(`Maksimal ${MAX_SALES} sales per nota.`);
  if (new Set(list).size !== list.length) throw new PosError("Sales yang sama dipilih lebih dari sekali.");
  return list;
}

/** Komisi yang diketik, searah dengan daftar sales. Yang tidak dikirim atau kosong = 0. */
export function readCommissions(v: unknown, count: number): string[] {
  const list: unknown = v ?? [];
  if (!Array.isArray(list) || list.length > MAX_SALES) throw new PosError("Data komisi tidak valid.");
  return Array.from({ length: count }, (_, i) =>
    readMoney(list[i] || "0", `Komisi sales ke-${i + 1}`, { allowZero: true }).toFixed(2),
  );
}

/** Periksa bentuk permintaan bayar dari browser. */
export function parseSale(raw: unknown): SaleInput {
  const cart = parseCart(raw);
  const r = raw as Record<string, unknown>;
  if (!isId(r.warehouseId)) throw new PosError("Pilih gudang.");
  const list = r.payments ?? [];
  if (!Array.isArray(list) || list.length > 10) throw new PosError("Data pembayaran tidak valid.");
  const payments = list.map((x: unknown): PayInput => {
    const p = (typeof x === "object" && x !== null ? x : {}) as Record<string, unknown>;
    const method = POS_METHODS.find((m) => m === p.method);
    if (!method) throw new PosError("Cara bayar tidak dikenal.");
    const label = METHOD_LABEL[method];
    const needBank = BANK_METHODS.includes(method);
    if (needBank && !isId(p.bankId)) throw new PosError(`${label}: pilih bank.`);
    if (method === "EMONEY" && !isId(p.eMoneyId)) throw new PosError("E-Money: pilih produk.");
    const reference = typeof p.reference === "string" ? p.reference.trim().slice(0, 60) || null : null;
    return {
      method,
      amount: method === "POINT" ? new D(0) : readMoney(p.amount, `Nilai ${label.toLowerCase()}`),
      ...(method === "POINT" && { points: readPoints(p.points) }),
      bankId: needBank ? (p.bankId as number) : null,
      eMoneyId: method === "EMONEY" ? (p.eMoneyId as number) : null,
      reference,
    };
  });
  if (payments.filter((p) => p.method === "POINT").length > 1) throw new PosError("Tukar poin cukup satu baris.");
  const sales = readSales(r.sales);
  return {
    clientKey: readClientKey(r.clientKey),
    cart,
    warehouseId: r.warehouseId,
    sales,
    commissions: readCommissions(r.commissions, sales.length),
    payments,
    expectedTotal: readMoney(r.expectedTotal, "Total", { allowZero: true }),
    note: typeof r.note === "string" ? r.note.trim().slice(0, 200) || null : null,
  };
}

export type SettledPayment = PayInput & { tendered: Dec | null }; // amount = nilai yang melunasi nota

/** Cocokkan pembayaran dengan total. Kembalian hanya dari tunai; jumlah alokasi selalu tepat sama dengan total. */
export function settlePayments(total: Dec, payments: PayInput[]): { settled: SettledPayment[]; change: Dec } {
  const zero = new D(0);
  const cash = payments.filter((p) => p.method === "CASH");
  if (cash.length > 1) throw new PosError("Pembayaran tunai cukup satu baris.");
  const other = payments.filter((p) => p.method !== "CASH");
  const nonCash = other.reduce((s, p) => s.add(p.amount), zero);
  if (nonCash.gt(total)) throw new PosError("Pembayaran nontunai melebihi total. Kembalian hanya dari tunai.");
  const rest = total.sub(nonCash);
  const settled: SettledPayment[] = other.map((p) => ({ ...p, tendered: null }));
  if (rest.isZero()) {
    if (cash.length > 0) throw new PosError("Nota sudah lunas tanpa tunai, hapus baris tunai.");
    return { settled, change: zero };
  }
  const tendered = cash[0]?.amount ?? zero;
  if (tendered.lt(rest)) throw new PosError(`Pembayaran kurang ${rest.sub(tendered).toFixed(2)}.`);
  settled.push({ ...cash[0], amount: rest, tendered });
  return { settled, change: tendered.sub(rest) };
}

export type SaleResult = {
  documentId: number;
  number: string;
  total: Dec;
  change: Dec;
  alreadyPosted: boolean; // true = permintaan berulang, tidak ada yang disimpan lagi
  shortages: { code: string; qty: Dec }[]; // bagian yang dijual saat stok kurang
  earned: number; // poin yang didapat pelanggan
};

export async function postSale(
  tx: Tx,
  ctx: { branch: BranchRef; userId: number; canDiscount: boolean; taxMode?: TaxMode; taxRate?: Dec | string },
  input: SaleInput,
): Promise<SaleResult> {
  const { branch, userId } = ctx;

  // 1. klik ganda: permintaan kedua menunggu di sini, lalu menerima nota yang sama
  await advisoryLock(tx, `pos:${input.clientKey}`);
  const old = await tx.document.findUnique({
    where: { clientKey: input.clientKey },
    include: { allocations: { include: { payment: true } }, points: true },
  });
  if (old) {
    if (old.branchId !== branch.id || old.userId !== userId || old.type !== "POS_SALE")
      throw new PosError("Transaksi ini milik kasir lain.");
    if (old.status === "VOID") throw new PosError("Nota ini sudah dibatalkan.");
    if (old.status === "POSTED") {
      // jawaban pertama hilang di jalan lalu keranjang diubah: jangan anggap isi yang baru sudah tersimpan
      if (!old.total.eq(input.expectedTotal)) {
        throw new PosError(
          `Keranjang ini sudah tersimpan sebagai nota ${old.number} dengan total ${old.total.toFixed(2)}. Kosongkan keranjang untuk transaksi baru.`,
        );
      }
      const change = old.allocations.reduce(
        (s, a) =>
          a.payment.direction === "IN" && a.payment.tendered ? s.add(a.payment.tendered).sub(a.payment.amount) : s,
        new D(0),
      );
      return {
        documentId: old.id,
        number: old.number,
        total: old.total,
        change,
        alreadyPosted: true,
        shortages: [],
        earned: old.points.filter((p) => p.type === "EARN").reduce((s, p) => s + p.points, 0),
      };
    }
  }

  // 2. shift terbuka; dikunci agar tidak ditutup di tengah penyimpanan
  const shift = await lockOpenShift(tx, branch.id, userId, "SHARE");

  // 3. harga dari database
  const warehouse = await tx.warehouse.findFirst({
    where: { id: input.warehouseId, branchId: branch.id, active: true },
  });
  if (!warehouse) throw new PosError("Gudang tidak ditemukan atau bukan milik cabang ini.");
  const cart = await priceCart(tx, input.cart, {
    timezone: branch.timezone,
    at: new Date(),
    canDiscount: ctx.canDiscount,
    taxMode: ctx.taxMode,
    taxRate: ctx.taxRate,
    round: true,
  });
  if (!cart.total.eq(input.expectedTotal)) {
    throw new PosError(
      `Total berubah menjadi ${cart.total.toFixed(2)} karena harga atau promo baru. Periksa lagi sebelum membayar.`,
    );
  }
  const rule = await readPointRule(tx);
  const points = input.payments.find((p) => p.method === "POINT")?.points ?? 0;
  if (points > 0) {
    if (rule.payValue === "0")
      throw new PointError("Poin belum bisa dipakai membayar. Isi nilai tukarnya di Aturan Poin.");
    await lockPoints(tx, cart.customerId, points);
  }
  const { settled, change } = settlePayments(
    cart.total,
    input.payments.map((p) => (p.points ? { ...p, amount: new D(rule.payValue).mul(p.points) } : p)),
  );
  const people = await tx.salesperson.findMany({ where: { id: { in: input.sales }, active: true } });
  if (people.length !== input.sales.length) throw new PosError("Sales tidak ditemukan atau nonaktif.");

  // 4. kunci stok DULU, baru ambil waktu: dua kasir yang menjual item sama mendapat waktu yang berurutan
  const leaves = await stockNeeds(tx, cart);
  await lockStock(
    tx,
    leaves.filter((l) => l.stocked).map((l) => ({ itemId: l.itemId, warehouseId: warehouse.id })),
  );
  const date = new Date();
  const number = await nextNumber(tx, branch, "KSR", date);

  // 5. dokumen; transaksi yang tadinya ditahan memakai baris Document yang sama
  const head = {
    number,
    type: "POS_SALE",
    status: "POSTED",
    date,
    customerId: cart.customerId,
    warehouseId: warehouse.id,
    userId,
    shiftId: shift.id,
    branchId: branch.id,
    clientKey: input.clientKey,
    subtotal: cart.subtotal,
    discount: cart.discount,
    tax: cart.tax,
    rounding: cart.rounding,
    total: cart.total,
    taxMode: cart.taxMode,
    taxRate: cart.taxRate,
    note: input.note,
  } as const;
  let documentId: number;
  if (old) {
    await tx.documentLine.deleteMany({ where: { documentId: old.id } });
    await tx.documentSales.deleteMany({ where: { documentId: old.id } });
    await tx.document.update({ where: { id: old.id }, data: head });
    documentId = old.id;
  } else {
    documentId = (await tx.document.create({ data: head, select: { id: true } })).id;
  }
  const netTotal = netTotals(cart);
  const saved = await tx.documentLine.createManyAndReturn({
    data: cart.lines.map((l, i) => ({
      documentId,
      lineNo: i + 1,
      itemId: l.itemId,
      itemUnitId: l.itemUnitId,
      qty: l.qty,
      conversion: l.conversion,
      price: l.unitPrice,
      discount: l.discountTiers.join("+") || null,
      discountPerUnit: l.discountPerUnit,
      total: l.net,
      netTotal: netTotal[i],
      salesCommission: l.salesCommission,
      serialNos: l.serials,
    })),
    select: { id: true, lineNo: true },
  });

  // 6. stok keluar FIFO (nota yang hanya berisi jasa tidak menyentuh stok)
  const goods = await issueGoods(
    tx,
    { branch, refType: "POS_SALE", refNo: number, date, warehouseId: warehouse.id },
    cart,
    leaves,
    saved.sort((x, y) => x.lineNo - y.lineNo).map((x) => x.id),
  );

  // 7. sales: tiap sales menurut sistem komisinya sendiri (lihat sales/commission.ts)
  const sellers = input.sales.map((salespersonId, i) => {
    const terms = termsOf(people.find((p) => p.id === salespersonId)!);
    const commission = commissionOf(terms, cart, new D(input.commissions?.[i] ?? 0));
    return { documentId, position: i + 1, salespersonId, ...terms, commission };
  });
  await tx.documentSales.createMany({ data: sellers });

  // 8. pembayaran
  const payAccounts = await paymentAccounts(tx, branch.id, "KSR", settled);
  for (const [i, p] of settled.entries()) {
    await tx.payment.create({
      data: {
        number: `${number}-${i + 1}`,
        date,
        method: p.method,
        amount: p.amount,
        tendered: p.tendered,
        bankId: p.bankId,
        eMoneyId: p.eMoneyId,
        reference: p.reference,
        branchId: branch.id,
        userId,
        shiftId: shift.id,
        allocations: { create: { documentId, amount: p.amount } },
      },
    });
  }

  // poin: yang dipakai membayar keluar, yang didapat masuk
  const earned =
    cart.customerId === null
      ? 0
      : earnedPoints(rule, {
          base: pointBase(cart.lines, netTotal),
          day: localDate(date, branch.timezone),
          total: cart.total,
          paidByPoint: settled.find((p) => p.method === "POINT")?.amount,
        });
  if (cart.customerId !== null)
    await postPoints(tx, { branch, userId, date, refNo: number }, { documentId }, cart.customerId, [
      { type: "PAY", points: -points },
      { type: "EARN", points: earned, expiresAt: expiryOf(rule, date, branch.timezone) },
    ]);

  // 9. jurnal
  const journal: JournalLineInput[] = settled.map((p, i) => ({ accountId: payAccounts[i], debit: p.amount }));
  journal.push(...(await saleJournalLines(tx, branch.id, "KSR", cart, goods)));
  await postJournal(tx, { branch, date, refType: "POS_SALE", refNo: number, note: `Kasir ${number}`, lines: journal });
  await postCommission(
    tx,
    { branch, date, refType: "POS_SALE", refNo: number },
    "KSR",
    sellers.map((s) => s.commission),
  );

  return {
    documentId,
    number,
    total: cart.total,
    change,
    alreadyPosted: false,
    shortages: goods.shortages,
    earned,
  };
}
