// Bagian bersama dokumen pembelian (pesanan, faktur): periksa isian browser, muat item, dan hitung di server.
import { Prisma } from "../generated/prisma/client";
import { checkDiscount } from "./discount";
import type { BranchRef } from "./journal";
import { advisoryLock } from "./lock";
import { localDate, startOfLocalDay } from "./opening";
import type { TaxMode } from "./pricing";
import { computePurchase, PurchaseError, type Purchase } from "./purchase-pricing";

export { PurchaseError } from "./purchase-pricing";

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;
type Tx = Prisma.TransactionClient;

export type PurchaseCtx = { branch: BranchRef; userId: number };
export const MAX_PURCHASE_LINES = 200;
const TAX_MODES: TaxMode[] = ["NONE", "EXCLUDE", "INCLUDE"];

export type DraftLine = {
  itemUnitId: number;
  qty: string;
  price: string;
  discount: string | null;
  sourceLineId: number | null; // faktur: baris pesanan asal
};
export type DraftInput = {
  supplierId: number;
  warehouseId: number;
  date: string; // YYYY-MM-DD menurut zona waktu cabang
  lines: DraftLine[];
  discount: string | null;
  otherCost: string;
  taxMode: TaxMode;
  taxRate: string;
  note: string | null;
};

const isId = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0 && v <= 2147483647;

/** Uang dari browser: hanya teks (angka JavaScript adalah float), maksimal 12 digit dan 2 desimal. */
export function readMoney(v: unknown, label: string): string {
  if (typeof v !== "string" || !/^\d{1,12}(\.\d{1,2})?$/.test(v)) throw new PurchaseError(`${label} tidak valid (angka, maksimal 2 desimal).`);
  return v;
}

function readDiscount(v: unknown, label: string): string | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v !== "string") throw new PurchaseError(`${label} tidak valid.`);
  const text = v.replace(/\s+/g, "");
  const bad = checkDiscount(text);
  if (bad) throw new PurchaseError(`${label}: ${bad}`);
  return text || null;
}

export function readKey(v: unknown): string {
  if (typeof v !== "string" || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v)) throw new PurchaseError("Kunci dokumen tidak valid, muat ulang halaman.");
  return v;
}

export function readVoidReason(v: unknown): string {
  const t = typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "";
  if (t.length < 3) throw new PurchaseError("Alasan pembatalan wajib diisi.");
  if (t.length > 200) throw new PurchaseError("Alasan pembatalan maksimal 200 huruf.");
  return t;
}

/** Periksa bentuk dokumen dari browser. Field lain (misalnya total) sengaja dibuang. */
export function parseDraft(raw: unknown): DraftInput {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  if (!isId(r.supplierId)) throw new PurchaseError("Pilih supplier.");
  if (!isId(r.warehouseId)) throw new PurchaseError("Pilih gudang.");
  if (typeof r.date !== "string") throw new PurchaseError("Tanggal tidak valid.");
  if (!Array.isArray(r.lines) || r.lines.length === 0) throw new PurchaseError("Belum ada barang.");
  if (r.lines.length > MAX_PURCHASE_LINES) throw new PurchaseError(`Maksimal ${MAX_PURCHASE_LINES} baris per dokumen.`);
  const taxMode = TAX_MODES.find((m) => m === r.taxMode);
  if (!taxMode) throw new PurchaseError("Cara pajak tidak dikenal.");
  const taxRate = taxMode === "NONE" ? "0" : r.taxRate;
  if (typeof taxRate !== "string" || !/^\d{1,3}(\.\d{1,2})?$/.test(taxRate) || new D(taxRate).gt(100)) throw new PurchaseError("Tarif pajak harus 0 sampai 100.");
  const lines = r.lines.map((x: unknown, i): DraftLine => {
    const where = `Baris ${i + 1}`;
    const l = (typeof x === "object" && x !== null ? x : {}) as Record<string, unknown>;
    if (!isId(l.itemUnitId)) throw new PurchaseError(`${where}: pilih item dan satuannya.`);
    if (typeof l.qty !== "string" || !/^\d{1,9}(\.\d{1,4})?$/.test(l.qty) || new D(l.qty).isZero()) {
      throw new PurchaseError(`${where}: jumlah harus lebih dari 0, maksimal 4 angka desimal.`);
    }
    const sourceLineId = l.sourceLineId ?? null;
    if (sourceLineId !== null && !isId(sourceLineId)) throw new PurchaseError(`${where}: baris pesanan tidak valid.`);
    return { itemUnitId: l.itemUnitId, qty: l.qty, price: readMoney(l.price, `${where}: harga`), discount: readDiscount(l.discount, `${where}: diskon`), sourceLineId };
  });
  return {
    supplierId: r.supplierId, warehouseId: r.warehouseId, date: r.date, lines, taxMode, taxRate,
    discount: readDiscount(r.discount, "Diskon nota"),
    otherCost: readMoney(r.otherCost || "0", "Biaya lain"),
    note: typeof r.note === "string" ? r.note.trim().slice(0, 200) || null : null,
  };
}

/** Hari ini = waktu sekarang; hari lain = awal hari itu di cabang. Tanggal yang belum terjadi ditolak. */
export function documentDate(text: string, timezone: string, now = new Date()): Date {
  const day = startOfLocalDay(text, timezone);
  if (!day) throw new PurchaseError("Tanggal tidak valid.");
  if (text === localDate(now, timezone)) return now;
  if (day > now) throw new PurchaseError("Tanggal tidak boleh melewati hari ini.");
  return day;
}

export type LoadedLine = { itemId: number; code: string; type: "GOODS" | "SERVICE" | "NON_INVENTORY"; conversion: Dec };
export type PricedDraft = Purchase & { items: LoadedLine[] }; // items searah dengan lines

/** Muat item, periksa boleh dibeli atau tidak, lalu hitung. Dipakai saat menyimpan dan sekali lagi saat memposting. */
export async function priceDraft(db: Tx, ctx: PurchaseCtx, input: DraftInput): Promise<PricedDraft> {
  const [supplier, warehouse, units] = await Promise.all([
    db.supplier.findUnique({ where: { id: input.supplierId }, select: { name: true, active: true } }),
    db.warehouse.findFirst({ where: { id: input.warehouseId, branchId: ctx.branch.id }, select: { name: true, active: true } }),
    db.itemUnit.findMany({ where: { id: { in: [...new Set(input.lines.map((l) => l.itemUnitId))] } }, include: { item: true } }),
  ]);
  if (!supplier) throw new PurchaseError("Supplier tidak ditemukan.");
  if (!supplier.active) throw new PurchaseError(`Supplier ${supplier.name} nonaktif.`);
  if (!warehouse) throw new PurchaseError("Gudang tidak ditemukan atau bukan milik cabang ini.");
  if (!warehouse.active) throw new PurchaseError(`Gudang ${warehouse.name} nonaktif.`);

  const byId = new Map(units.map((u) => [u.id, u]));
  const items = input.lines.map((l, i): LoadedLine => {
    const u = byId.get(l.itemUnitId);
    if (!u) throw new PurchaseError(`Baris ${i + 1}: satuan item tidak ditemukan.`);
    const { item } = u;
    if (!item.active) throw new PurchaseError(`Item ${item.code} nonaktif.`);
    if (item.type === "ASSEMBLY") throw new PurchaseError(`Item ${item.code} adalah rakitan. Beli komponennya.`);
    if (item.useSerial) throw new PurchaseError(`Item ${item.code} memakai nomor seri, belum didukung di pembelian.`);
    return { itemId: item.id, code: item.code, type: item.type, conversion: u.conversion };
  });
  const result = computePurchase({
    lines: input.lines.map((l, i) => ({ qty: l.qty, price: l.price, discount: l.discount, conversion: items[i].conversion, stocked: items[i].type === "GOODS" })),
    discount: input.discount, otherCost: input.otherCost, taxMode: input.taxMode, taxRate: input.taxRate,
  });
  if (result.total.gte("1e15")) throw new PurchaseError("Total terlalu besar.");
  return { ...result, items };
}

/** Kolom Document dan baris yang sama untuk pesanan dan faktur. */
export function draftData(input: DraftInput, priced: PricedDraft, date: Date) {
  return {
    head: {
      supplierId: input.supplierId, warehouseId: input.warehouseId, date, note: input.note,
      discount: input.discount, taxMode: input.taxMode, taxRate: input.taxRate,
      subtotal: priced.subtotal, tax: priced.tax, otherCost: priced.otherCost, total: priced.total,
    },
    lines: input.lines.map((l, i) => ({
      itemId: priced.items[i].itemId, itemUnitId: l.itemUnitId, qty: l.qty, conversion: priced.items[i].conversion,
      price: l.price, discount: l.discount, total: priced.lines[i].net, lineNo: i + 1, sourceLineId: l.sourceLineId,
    })),
  };
}

/** Isian asli dari dokumen yang tersimpan, untuk dihitung ulang saat posting. */
export function storedDraft(
  doc: Prisma.DocumentGetPayload<{ include: { lines: true } }>,
  timezone: string,
): DraftInput {
  if (doc.supplierId === null || doc.warehouseId === null) throw new PurchaseError("Supplier atau gudang belum diisi.");
  return {
    supplierId: doc.supplierId, warehouseId: doc.warehouseId, date: localDate(doc.date, timezone),
    discount: doc.discount, otherCost: doc.otherCost.toFixed(2), taxMode: doc.taxMode, taxRate: doc.taxRate.toString(), note: doc.note,
    lines: [...doc.lines].sort((a, b) => a.lineNo - b.lineNo).map((l) => ({
      itemUnitId: l.itemUnitId, qty: l.qty.toString(), price: l.price.toFixed(2), discount: l.discount, sourceLineId: l.sourceLineId,
    })),
  };
}

/** Semua perubahan satu dokumen berjalan bergantian. Urutan kunci: faktur/retur, pesanan, stok, lalu nomor. */
export const lockDocument = (tx: Tx, id: number) => advisoryLock(tx, `doc:${id}`);

export type MoneyInput = { method: "CASH" | "TRANSFER"; bankId: number | null; reference: string | null; amount: string };

export function parseMoneyInput(raw: unknown): MoneyInput {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const method = r.method === "CASH" || r.method === "TRANSFER" ? r.method : null;
  if (!method) throw new PurchaseError("Cara bayar tidak dikenal.");
  if (method === "TRANSFER" && !isId(r.bankId)) throw new PurchaseError("Pilih bank.");
  const amount = readMoney(r.amount, "Jumlah uang");
  if (new D(amount).isZero()) throw new PurchaseError("Jumlah uang harus lebih dari 0.");
  return { method, amount, bankId: method === "TRANSFER" ? (r.bankId as number) : null, reference: typeof r.reference === "string" ? r.reference.trim().slice(0, 60) || null : null };
}

/** Akun kas atau bank untuk uang keluar dan masuk pembelian. cashAccount = akun tunai dari Setting Perkiraan. */
export async function moneyAccount(tx: Tx, p: MoneyInput, cashAccount: () => Promise<number>): Promise<number> {
  if (p.method === "CASH") return cashAccount();
  const bank = await tx.bank.findUnique({ where: { id: p.bankId ?? 0 } });
  if (!bank || !bank.active) throw new PurchaseError("Bank tidak ditemukan atau nonaktif.");
  if (bank.debitAccountId === null) throw new PurchaseError(`Bank ${bank.name} belum punya akun. Atur di menu Bank.`);
  return bank.debitAccountId;
}
