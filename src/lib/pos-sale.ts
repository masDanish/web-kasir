// Simpan nota kasir: dokumen, stok, pembayaran, komisi, dan jurnal dalam SATU transaksi database.
// Pemanggil: prisma.$transaction((tx) => postSale(tx, ...)). Kesalahan apa pun membatalkan semuanya.
import { Prisma, type PayMethod } from "../generated/prisma/client";
import { explodeAssembly, type Parts } from "./assembly";
import { mappedAccounts, postJournal, type BranchRef, type JournalLineInput } from "./journal";
import { advisoryLock } from "./lock";
import { nextNumber } from "./numbering";
import { parseCart, PosError, priceCart, type Cart, type PricedCart } from "./pos-pricing";
import { roundMoney, type TaxMode } from "./pricing";
import { lockOpenShift, METHOD_LABEL, readMoney } from "./shift";
import { lockStock, postStockOut } from "./stock";
import { itemAccounts } from "./stock-journal";

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;
type Tx = Prisma.TransactionClient;

export const MAX_SALES = 4; // sama dengan iPOS
export const POS_METHODS = ["CASH", "TRANSFER", "DEBIT_CARD", "CREDIT_CARD", "QRIS", "EMONEY"] as const satisfies readonly PayMethod[];
export type PosMethod = (typeof POS_METHODS)[number];
const BANK_METHODS: readonly PosMethod[] = ["TRANSFER", "DEBIT_CARD", "CREDIT_CARD", "QRIS"];

export type PayInput = {
  method: PosMethod;
  amount: Dec; // CASH: uang yang diterima (boleh lebih); lainnya: nilai yang dibayarkan
  bankId: number | null;
  eMoneyId: number | null;
  reference: string | null;
};
export type SaleInput = {
  clientKey: string;
  cart: Cart;
  warehouseId: number;
  sales: number[];
  payments: PayInput[];
  expectedTotal: Dec; // total yang dilihat kasir; bila berbeda dengan hitungan server, ditolak
  note: string | null;
};

const isId = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0 && v <= 2147483647;

export function readClientKey(v: unknown): string {
  if (typeof v !== "string" || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v)) throw new PosError("Kunci transaksi tidak valid, muat ulang halaman.");
  return v;
}

export function readSales(v: unknown): number[] {
  const list = v ?? [];
  if (!Array.isArray(list) || !list.every(isId)) throw new PosError("Data sales tidak valid.");
  if (list.length > MAX_SALES) throw new PosError(`Maksimal ${MAX_SALES} sales per nota.`);
  if (new Set(list).size !== list.length) throw new PosError("Sales yang sama dipilih lebih dari sekali.");
  return list;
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
      amount: readMoney(p.amount, `Nilai ${label.toLowerCase()}`),
      bankId: needBank ? (p.bankId as number) : null,
      eMoneyId: method === "EMONEY" ? (p.eMoneyId as number) : null,
      reference,
    };
  });
  return {
    clientKey: readClientKey(r.clientKey),
    cart,
    warehouseId: r.warehouseId,
    sales: readSales(r.sales),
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

/** Bagi nilai menurut bobot, 2 desimal; sisa pembulatan masuk bobot terbesar agar jumlahnya tepat. */
export function allocate(amount: Dec, weights: Dec[]): Dec[] {
  const sum = weights.reduce((s, w) => s.add(w), new D(0));
  if (amount.isZero() || sum.isZero()) return weights.map(() => new D(0));
  const out = weights.map((w) => roundMoney(amount.mul(w).div(sum)));
  const diff = amount.sub(out.reduce((s, v) => s.add(v), new D(0)));
  const top = weights.reduce((best, w, i) => (w.gt(weights[best]) ? i : best), 0);
  out[top] = out[top].add(diff);
  return out;
}

/** Susunan rakitan yang dibutuhkan, dimuat bertingkat. */
async function loadParts(tx: Tx, rootIds: number[]): Promise<Parts> {
  const parts: Parts = new Map();
  let next = [...new Set(rootIds)];
  while (next.length > 0) {
    const rows = await tx.assemblyPart.findMany({ where: { assemblyId: { in: next } }, orderBy: { componentId: "asc" } });
    for (const id of next) parts.set(id, rows.filter((r) => r.assemblyId === id).map((r) => ({ componentId: r.componentId, qty: r.qty.toString() })));
    next = [...new Set(rows.map((r) => r.componentId))].filter((id) => !parts.has(id));
  }
  return parts;
}

type Leaf = { line: number; itemId: number; qty: Dec; stocked: boolean };

/** Barang yang benar-benar keluar untuk tiap baris (rakitan diurai menjadi komponennya). */
export async function stockNeeds(tx: Tx, cart: PricedCart): Promise<Leaf[]> {
  const parts = await loadParts(tx, cart.lines.filter((l) => l.type === "ASSEMBLY").map((l) => l.itemId));
  const raw = cart.lines.flatMap((l, line): { line: number; itemId: number; qty: Dec }[] => {
    if (l.type !== "ASSEMBLY") return [{ line, itemId: l.itemId, qty: l.baseQty }];
    if ((parts.get(l.itemId) ?? []).length === 0) throw new PosError(`Rakitan ${l.code} belum punya komponen.`);
    return [...explodeAssembly(parts, l.itemId, l.baseQty.toString())].map(([itemId, qty]) => ({ line, itemId, qty }));
  });
  const items = await tx.item.findMany({
    where: { id: { in: [...new Set(raw.map((r) => r.itemId))] } },
    select: { id: true, code: true, type: true, useSerial: true },
  });
  const byId = new Map(items.map((i) => [i.id, i]));
  return raw.map((r) => {
    const item = byId.get(r.itemId)!;
    if (item.type === "ASSEMBLY") throw new PosError(`Rakitan ${item.code} belum punya komponen.`);
    if (item.useSerial) throw new PosError(`Item ${item.code} memakai nomor seri, belum didukung di kasir.`);
    return { ...r, qty: r.qty.toDecimalPlaces(4, D.ROUND_HALF_UP), stocked: item.type === "GOODS" };
  });
}

/** Akun penerima uang untuk tiap pembayaran. */
async function paymentAccounts(tx: Tx, branchId: number, payments: SettledPayment[]): Promise<number[]> {
  const banks = await tx.bank.findMany({ where: { id: { in: payments.flatMap((p) => p.bankId ?? []) } } });
  const wallets = await tx.eMoneyProduct.findMany({ where: { id: { in: payments.flatMap((p) => p.eMoneyId ?? []) } } });
  const out: number[] = [];
  for (const p of payments) {
    if (p.method === "CASH") {
      out.push((await mappedAccounts(tx, branchId, ["KSR_TUNAI"])).KSR_TUNAI);
    } else if (p.method === "EMONEY") {
      const w = wallets.find((x) => x.id === p.eMoneyId);
      if (!w || !w.active) throw new PosError("Produk e-money tidak ditemukan atau nonaktif.");
      if (w.accountId === null) throw new PosError(`E-Money ${w.name} belum punya akun.`);
      out.push(w.accountId);
    } else {
      const b = banks.find((x) => x.id === p.bankId);
      if (!b || !b.active) throw new PosError("Bank tidak ditemukan atau nonaktif.");
      // kartu kredit memakai akun kartu kredit bank; debit, transfer, dan QRIS memakai akun kartu debit
      const credit = p.method === "CREDIT_CARD";
      const key = credit ? "KSR_KK" : "KSR_DEBIT";
      out.push((credit ? b.creditAccountId : b.debitAccountId) ?? (await mappedAccounts(tx, branchId, [key]))[key]);
    }
  }
  return out;
}

const REVENUE = {
  GOODS: ["revenueAccountId", "ITEM_JUAL"],
  ASSEMBLY: ["revenueAccountId", "ITEM_JUAL"],
  SERVICE: ["serviceAccountId", "ITEM_JASA"],
  NON_INVENTORY: ["nonInventoryAccountId", "ITEM_NONINVENTORY"],
} as const;

export type SaleResult = {
  documentId: number;
  number: string;
  total: Dec;
  change: Dec;
  alreadyPosted: boolean; // true = permintaan berulang, tidak ada yang disimpan lagi
  shortages: { code: string; qty: Dec }[]; // bagian yang dijual saat stok kurang
};

export async function postSale(
  tx: Tx,
  ctx: { branch: BranchRef; userId: number; canDiscount: boolean; taxMode?: TaxMode; taxRate?: Dec | string },
  input: SaleInput,
): Promise<SaleResult> {
  const { branch, userId } = ctx;

  // 1. klik ganda: permintaan kedua menunggu di sini, lalu menerima nota yang sama
  await advisoryLock(tx, `pos:${input.clientKey}`);
  const old = await tx.document.findUnique({ where: { clientKey: input.clientKey }, include: { allocations: { include: { payment: true } } } });
  if (old) {
    if (old.branchId !== branch.id || old.userId !== userId || old.type !== "POS_SALE") throw new PosError("Transaksi ini milik kasir lain.");
    if (old.status === "VOID") throw new PosError("Nota ini sudah dibatalkan.");
    if (old.status === "POSTED") {
      // jawaban pertama hilang di jalan lalu keranjang diubah: jangan anggap isi yang baru sudah tersimpan
      if (!old.total.eq(input.expectedTotal)) {
        throw new PosError(`Keranjang ini sudah tersimpan sebagai nota ${old.number} dengan total ${old.total.toFixed(2)}. Kosongkan keranjang untuk transaksi baru.`);
      }
      const change = old.allocations.reduce((s, a) => (a.payment.direction === "IN" && a.payment.tendered ? s.add(a.payment.tendered).sub(a.payment.amount) : s), new D(0));
      return { documentId: old.id, number: old.number, total: old.total, change, alreadyPosted: true, shortages: [] };
    }
  }

  // 2. shift terbuka; dikunci agar tidak ditutup di tengah penyimpanan
  const shift = await lockOpenShift(tx, branch.id, userId, "SHARE");

  // 3. harga dari database
  const warehouse = await tx.warehouse.findFirst({ where: { id: input.warehouseId, branchId: branch.id, active: true } });
  if (!warehouse) throw new PosError("Gudang tidak ditemukan atau bukan milik cabang ini.");
  const cart = await priceCart(tx, input.cart, { timezone: branch.timezone, at: new Date(), canDiscount: ctx.canDiscount, taxMode: ctx.taxMode, taxRate: ctx.taxRate });
  if (!cart.total.eq(input.expectedTotal)) {
    throw new PosError(`Total berubah menjadi ${cart.total.toFixed(2)} karena harga atau promo baru. Periksa lagi sebelum membayar.`);
  }
  const { settled, change } = settlePayments(cart.total, input.payments);
  const people = await tx.salesperson.findMany({ where: { id: { in: input.sales }, active: true } });
  if (people.length !== input.sales.length) throw new PosError("Sales tidak ditemukan atau nonaktif.");

  // 4. kunci stok DULU, baru ambil waktu: dua kasir yang menjual item sama mendapat waktu yang berurutan
  const leaves = await stockNeeds(tx, cart);
  const out = leaves.filter((l) => l.stocked);
  await lockStock(tx, out.map((l) => ({ itemId: l.itemId, warehouseId: warehouse.id })));
  const date = new Date();
  const number = await nextNumber(tx, branch, "KSR", date);

  // 5. dokumen; transaksi yang tadinya ditahan memakai baris Document yang sama
  const head = {
    number, type: "POS_SALE", status: "POSTED", date, customerId: cart.customerId, warehouseId: warehouse.id,
    userId, shiftId: shift.id, branchId: branch.id, clientKey: input.clientKey,
    subtotal: cart.subtotal, discount: cart.discount, tax: cart.tax, total: cart.total,
    taxMode: cart.taxMode, taxRate: cart.taxRate, note: input.note,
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
  const saved = await tx.documentLine.createManyAndReturn({
    data: cart.lines.map((l, i) => ({
      documentId, lineNo: i + 1, itemId: l.itemId, itemUnitId: l.itemUnitId, qty: l.qty, conversion: l.conversion,
      price: l.unitPrice, discount: l.discountTiers.join("+") || null, total: l.net,
    })),
    select: { id: true, lineNo: true },
  });
  const lineId = new Map(saved.map((s) => [s.lineNo - 1, s.id]));

  // 6. stok keluar FIFO (nota yang hanya berisi jasa tidak menyentuh stok)
  const done = out.length === 0 ? [] : (await postStockOut(tx, {
    branch, refType: "POS_SALE", refNo: number, date,
    lines: out.map((l) => ({ itemId: l.itemId, warehouseId: warehouse.id, qty: l.qty, docLineId: lineId.get(l.line) })),
  })).done;
  const costOf = new Map(out.map((l, i) => [l, done[i].totalCost]));
  for (const [i, id] of lineId) {
    const cost = leaves.filter((l) => l.line === i).reduce((s, l) => s.add(costOf.get(l) ?? 0), new D(0));
    if (!cost.isZero()) await tx.documentLine.update({ where: { id }, data: { cost } });
  }
  const components = leaves.filter((l) => cart.lines[l.line].type === "ASSEMBLY");
  if (components.length > 0) {
    await tx.documentLineComponent.createMany({
      data: components.map((l) => ({ documentLineId: lineId.get(l.line)!, componentId: l.itemId, qty: l.qty, cost: costOf.get(l) ?? new D(0) })),
    });
  }

  // 7. sales: nilai sebelum pajak dibagi rata, dikali persen komisi masing-masing (BELUM diverifikasi di iPOS)
  if (input.sales.length > 0) {
    const share = cart.total.sub(cart.tax).div(input.sales.length);
    await tx.documentSales.createMany({
      data: input.sales.map((salespersonId, i) => ({
        documentId, position: i + 1, salespersonId,
        commission: roundMoney(share.mul(people.find((p) => p.id === salespersonId)!.commissionRate).div(100)),
      })),
    });
  }

  // 8. pembayaran
  const payAccounts = await paymentAccounts(tx, branch.id, settled);
  for (const [i, p] of settled.entries()) {
    await tx.payment.create({
      data: {
        number: `${number}-${i + 1}`, date, method: p.method, amount: p.amount, tendered: p.tendered,
        bankId: p.bankId, eMoneyId: p.eMoneyId, reference: p.reference, branchId: branch.id, userId, shiftId: shift.id,
        allocations: { create: { documentId, amount: p.amount } },
      },
    });
  }

  // 9. jurnal
  const items = await tx.item.findMany({ where: { id: { in: cart.lines.map((l) => l.itemId) } } });
  const itemOf = new Map(items.map((i) => [i.id, i]));
  const revenue = cart.lines.map((l) => {
    const [field, key] = REVENUE[l.type];
    return { accountId: itemOf.get(l.itemId)![field], key };
  });
  const keys = new Set<string>(revenue.filter((r, i) => r.accountId === null && !cart.lines[i].net.isZero()).map((r) => r.key));
  if (!cart.discountAmount.isZero()) keys.add("KSR_POT");
  if (!cart.tax.isZero()) keys.add("KSR_PAJAK");
  // HPP rakitan memakai akun HPP milik rakitan, bukan milik komponennya
  const assemblyCogs = components.some((l) => l.stocked && itemOf.get(cart.lines[l.line].itemId)!.cogsAccountId === null);
  if (assemblyCogs) keys.add("ITEM_HPP");
  const map = await mappedAccounts(tx, branch.id, [...keys]);

  const journal: JournalLineInput[] = settled.map((p, i) => ({ accountId: payAccounts[i], debit: p.amount }));
  if (!cart.discountAmount.isZero()) journal.push({ accountId: map.KSR_POT, debit: cart.discountAmount });
  if (!cart.tax.isZero()) journal.push({ accountId: map.KSR_PAJAK, credit: cart.tax });
  // pajak termasuk harga: dikeluarkan dari pendapatan tiap baris secara proporsional
  const inside = allocate(cart.taxMode === "INCLUDE" ? cart.tax : new D(0), cart.lines.map((l) => l.net));
  cart.lines.forEach((l, i) => {
    if (!l.net.isZero()) journal.push({ accountId: revenue[i].accountId ?? map[revenue[i].key], credit: l.net.sub(inside[i]) });
  });
  if (out.length > 0) {
    const acc = await itemAccounts(tx, branch.id, out.map((l) => l.itemId));
    for (const l of out) {
      const cost = costOf.get(l)!;
      if (cost.isZero()) continue;
      const parent = cart.lines[l.line];
      const cogs = parent.type === "ASSEMBLY" ? (itemOf.get(parent.itemId)!.cogsAccountId ?? map.ITEM_HPP) : acc.get(l.itemId)!.cogs;
      journal.push({ accountId: cogs, debit: cost }, { accountId: acc.get(l.itemId)!.inventory, credit: cost });
    }
  }
  await postJournal(tx, { branch, date, refType: "POS_SALE", refNo: number, note: `Kasir ${number}`, lines: journal });

  const codes = await tx.item.findMany({ where: { id: { in: done.filter((d) => d.shortageQty.gt(0)).map((d) => d.itemId) } }, select: { id: true, code: true } });
  return {
    documentId, number, total: cart.total, change, alreadyPosted: false,
    shortages: done.filter((d) => d.shortageQty.gt(0)).map((d) => ({ code: codes.find((c) => c.id === d.itemId)!.code, qty: d.shortageQty })),
  };
}
