// Bagian bersama dokumen pembelian (pesanan, faktur): periksa isian browser, muat item, dan hitung di server.
import { Prisma } from "../../generated/prisma/client";
import { checkDiscount } from "../catalog/discount";
import { controlAccounts } from "../accounting/finance";
import type { BranchRef } from "../accounting/journal";
import { dateLocked, isLimited } from "../core/limit-scope";
import { advisoryLock } from "../core/lock";
import { nextNumber } from "../core/numbering";
import { readSerials } from "../stock/serial";
import { localDate, startOfLocalDay } from "../core/dates";
import type { TaxMode } from "../catalog/pricing";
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
  discountPerUnit: string | null; // potongan Rp per satuan transaksi; discount lalu kosong
  sourceLineId: number | null; // faktur: baris pesanan asal
  serials?: string[]; // faktur: boleh belum lengkap selama draf
};
export type PricingInput = {
  lines: DraftLine[];
  discount: string | null;
  otherCost: string;
  taxMode: TaxMode;
  taxRate: string;
  /** Pilihan iPOS di faktur dan retur tanpa faktur; pesanan selalu memakai bawaan. */
  accounts: DocAccounts;
};
export type DocAccounts = {
  otherCostSeparate: boolean; // biaya lain dibayar terpisah dari otherCostFromId
  otherCostFromId: number | null;
  otherCostAccountId: number | null; // kosong = faktur: masuk HPP, retur: RB_BIAYA
  taxAccountId: number | null; // kosong = Setting Perkiraan
};
export const NO_ACCOUNTS: DocAccounts = {
  otherCostSeparate: false,
  otherCostFromId: null,
  otherCostAccountId: null,
  taxAccountId: null,
};
export const hasAccounts = (a: DocAccounts) =>
  a.otherCostSeparate || a.otherCostFromId !== null || a.otherCostAccountId !== null || a.taxAccountId !== null;
export type DraftInput = PricingInput & {
  supplierId: number;
  warehouseId: number;
  date: string; // YYYY-MM-DD menurut zona waktu cabang
  note: string | null;
};

const isId = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0 && v <= 2147483647;

function readAccount(v: unknown, label: string): number | null {
  if (v === undefined || v === null || v === "" || v === 0) return null;
  if (!isId(v)) throw new PurchaseError(`${label} tidak valid.`);
  return v;
}

/** Pilihan akun dari browser. Biaya terpisah wajib menyebut akun kas yang membayarnya. */
export function readAccounts(raw: unknown): DocAccounts {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const otherCostSeparate = r.otherCostSeparate === true;
  const otherCostFromId = readAccount(r.otherCostFromId, "Akun pembayar biaya lain");
  return {
    otherCostSeparate,
    otherCostFromId: otherCostSeparate ? otherCostFromId : null,
    otherCostAccountId: readAccount(r.otherCostAccountId, "Akun biaya lain"),
    taxAccountId: readAccount(r.taxAccountId, "Akun pajak"),
  };
}

/** Uang dari browser: hanya teks (angka JavaScript adalah float), maksimal 12 digit dan 2 desimal. */
export function readMoney(v: unknown, label: string): string {
  if (typeof v !== "string" || !/^\d{1,12}(\.\d{1,2})?$/.test(v))
    throw new PurchaseError(`${label} tidak valid (angka, maksimal 2 desimal).`);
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
  if (typeof v !== "string" || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v))
    throw new PurchaseError("Kunci dokumen tidak valid, muat ulang halaman.");
  return v;
}

export function readVoidReason(v: unknown): string {
  const t = typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "";
  if (t.length < 3) throw new PurchaseError("Alasan pembatalan wajib diisi.");
  if (t.length > 200) throw new PurchaseError("Alasan pembatalan maksimal 200 huruf.");
  return t;
}

/** Periksa barang, diskon, pajak, dan biaya dari browser. Field lain (misalnya total) sengaja dibuang. */
export function parsePricing(raw: unknown): PricingInput {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  if (!Array.isArray(r.lines) || r.lines.length === 0) throw new PurchaseError("Belum ada barang.");
  if (r.lines.length > MAX_PURCHASE_LINES) throw new PurchaseError(`Maksimal ${MAX_PURCHASE_LINES} baris per dokumen.`);
  const taxMode = TAX_MODES.find((m) => m === r.taxMode);
  if (!taxMode) throw new PurchaseError("Cara pajak tidak dikenal.");
  const taxRate = taxMode === "NONE" ? "0" : r.taxRate;
  if (typeof taxRate !== "string" || !/^\d{1,3}(\.\d{1,2})?$/.test(taxRate) || new D(taxRate).gt(100))
    throw new PurchaseError("Tarif pajak harus 0 sampai 100.");
  const lines = r.lines.map((x: unknown, i): DraftLine => {
    const where = `Baris ${i + 1}`;
    const l = (typeof x === "object" && x !== null ? x : {}) as Record<string, unknown>;
    if (!isId(l.itemUnitId)) throw new PurchaseError(`${where}: pilih item dan satuannya.`);
    if (typeof l.qty !== "string" || !/^\d{1,9}(\.\d{1,4})?$/.test(l.qty) || new D(l.qty).isZero()) {
      throw new PurchaseError(`${where}: jumlah harus lebih dari 0, maksimal 4 angka desimal.`);
    }
    const sourceLineId = l.sourceLineId ?? null;
    const perUnit = l.discountPerUnit ?? null;
    if (sourceLineId !== null && !isId(sourceLineId)) throw new PurchaseError(`${where}: baris pesanan tidak valid.`);
    return {
      itemUnitId: l.itemUnitId,
      qty: l.qty,
      price: readMoney(l.price, `${where}: harga`),
      discount: readDiscount(l.discount, `${where}: diskon`),
      discountPerUnit:
        perUnit === null || perUnit === "" ? null : readMoney(perUnit, `${where}: potongan Rp per satuan`),
      sourceLineId,
      serials: readSerials(l.serials, where, PurchaseError),
    };
  });
  return {
    lines,
    taxMode,
    taxRate,
    discount: readDiscount(r.discount, "Diskon nota"),
    otherCost: readMoney(r.otherCost || "0", "Biaya lain"),
    accounts: readAccounts(r.accounts),
  };
}

/** Periksa satu dokumen lengkap dari browser. */
export function parseDraft(raw: unknown): DraftInput {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  if (!isId(r.supplierId)) throw new PurchaseError("Pilih supplier.");
  if (!isId(r.warehouseId)) throw new PurchaseError("Pilih gudang.");
  if (typeof r.date !== "string") throw new PurchaseError("Tanggal tidak valid.");
  return {
    ...parsePricing(raw),
    supplierId: r.supplierId,
    warehouseId: r.warehouseId,
    date: r.date,
    note: typeof r.note === "string" ? r.note.trim().slice(0, 200) || null : null,
  };
}

/**
 * Hari ini = waktu sekarang; hari lain = detik terakhir hari itu di cabang, supaya penjualan pada hari yang sama
 * tidak membuat faktur bertanggal mundur ditolak mesin stok. Tanggal yang belum terjadi ditolak.
 */
export function documentDate(text: string, timezone: string, now = new Date()): Date {
  const day = startOfLocalDay(text, timezone);
  if (!day) throw new PurchaseError("Tanggal tidak valid.");
  if (text === localDate(now, timezone)) return now;
  if (day > now) throw new PurchaseError("Tanggal tidak boleh melewati hari ini.");
  const next = startOfLocalDay(localDate(new Date(day.getTime() + 36 * 3_600_000), timezone), timezone)!;
  return new Date(next.getTime() - 1000);
}

/** Tanggal yang diketik pengguna. Role yang tanggalnya dikunci hanya boleh memakai hari ini atau tanggal lama dokumennya. */
export function inputDate(text: string, timezone: string, old: Date | null = null): Date {
  if (dateLocked() && text !== localDate(new Date(), timezone) && (!old || text !== localDate(old, timezone)))
    throw new PurchaseError("Role Anda tidak boleh mengubah tanggal transaksi. Pakai tanggal hari ini.");
  return documentDate(text, timezone);
}

/** Tolak akun pilihan dari role yang akunnya dikunci, kecuali sama dengan yang sudah tersimpan. */
export function guardAccounts(next: object, old: object = {}): void {
  if (!isLimited("akun")) return;
  const before = old as Record<string, unknown>;
  if (Object.entries(next).some(([k, v]) => (v || null) !== (before[k] || null)))
    throw new PurchaseError("Role Anda tidak boleh memilih akun transaksi. Kosongkan pilihan akunnya.");
}

type Discounts = Pick<PricingInput, "discount"> & {
  lines: Pick<DraftLine, "itemUnitId" | "discount" | "discountPerUnit">[];
};
/** Tolak potongan dari role yang potongannya dikunci, kecuali sama dengan draf lama atau pesanannya. */
export function guardDiscounts(next: Discounts, approved: Discounts[] = []): void {
  if (!isLimited("potongan")) return;
  const empty = (v: string | null | undefined) => !v || !/[1-9]/.test(v);
  const same = (a: string | null | undefined, b: string | null | undefined) =>
    (empty(a) && empty(b)) || a === b || (!empty(a) && !empty(b) && Number(a) === Number(b));
  const known = approved.flatMap((a) => a.lines);
  if (!empty(next.discount) && !approved.some((a) => same(a.discount, next.discount)))
    throw new PurchaseError("Role Anda tidak boleh mengisi diskon nota.");
  next.lines.forEach((l, i) => {
    if (empty(l.discount) && empty(l.discountPerUnit)) return;
    if (
      !known.some(
        (k) =>
          k.itemUnitId === l.itemUnitId && same(k.discount, l.discount) && same(k.discountPerUnit, l.discountPerUnit),
      )
    )
      throw new PurchaseError(`Baris ${i + 1}: role Anda tidak boleh mengisi potongan.`);
  });
}

/** Jatuh tempo pilihan pengguna, atau tanggal faktur + lama kredit bila kosong. */
export function dueDateOf(text: string | null, date: Date, creditDays: number, timezone: string): Date {
  if (text === null)
    return startOfLocalDay(localDate(new Date(date.getTime() + creditDays * 86_400_000), timezone), timezone)!;
  const due = startOfLocalDay(text, timezone);
  if (!due) throw new PurchaseError("Tanggal jatuh tempo tidak valid.");
  if (localDate(due, timezone) < localDate(date, timezone))
    throw new PurchaseError("Jatuh tempo tidak boleh sebelum tanggal faktur.");
  return due;
}

export type LoadedLine = { itemId: number; code: string; type: "GOODS" | "SERVICE" | "NON_INVENTORY"; conversion: Dec };
export type PricedDraft = Purchase & { items: LoadedLine[] }; // items searah dengan lines

/** Muat item, periksa boleh dibeli atau tidak, lalu hitung. Dipakai saat menyimpan dan sekali lagi saat memposting. */
export async function priceDraft(db: Tx, ctx: PurchaseCtx, input: DraftInput): Promise<PricedDraft> {
  // berurutan, bukan Promise.all: satu transaksi memakai satu koneksi
  const supplier = await db.supplier.findUnique({
    where: { id: input.supplierId },
    select: { name: true, active: true },
  });
  const warehouse = await db.warehouse.findFirst({
    where: { id: input.warehouseId, branchId: ctx.branch.id },
    select: { name: true, active: true },
  });
  if (!supplier) throw new PurchaseError("Supplier tidak ditemukan.");
  if (!supplier.active) throw new PurchaseError(`Supplier ${supplier.name} nonaktif.`);
  if (!warehouse) throw new PurchaseError("Gudang tidak ditemukan atau bukan milik cabang ini.");
  if (!warehouse.active) throw new PurchaseError(`Gudang ${warehouse.name} nonaktif.`);
  return priceLines(db, input);
}

export async function priceLines(db: Tx, input: PricingInput): Promise<PricedDraft> {
  const units = await db.itemUnit.findMany({
    where: { id: { in: [...new Set(input.lines.map((l) => l.itemUnitId))] } },
    include: { item: true },
  });
  const byId = new Map(units.map((u) => [u.id, u]));
  const items = input.lines.map((l, i): LoadedLine => {
    const u = byId.get(l.itemUnitId);
    if (!u) throw new PurchaseError(`Baris ${i + 1}: satuan item tidak ditemukan.`);
    const { item } = u;
    if (!item.active) throw new PurchaseError(`Item ${item.code} nonaktif.`);
    if (item.type === "ASSEMBLY") throw new PurchaseError(`Item ${item.code} adalah rakitan. Beli komponennya.`);
    if (!item.useSerial && l.serials?.length) throw new PurchaseError(`Item ${item.code} tidak memakai nomor seri.`);
    return { itemId: item.id, code: item.code, type: item.type, conversion: u.conversion };
  });
  const result = computePurchase({
    lines: input.lines.map((l, i) => ({
      qty: l.qty,
      price: l.price,
      discount: l.discount,
      discountPerUnit: l.discountPerUnit,
      conversion: items[i].conversion,
      stocked: items[i].type === "GOODS",
    })),
    discount: input.discount,
    otherCost: input.otherCost,
    otherCostSeparate: input.accounts.otherCostSeparate,
    otherCostExpensed: input.accounts.otherCostAccountId !== null,
    taxMode: input.taxMode,
    taxRate: input.taxRate,
  });
  if (result.otherCostSeparate && input.accounts.otherCostFromId === null)
    throw new PurchaseError("Pilih akun kas yang membayar biaya lain.");
  if (result.total.gte("1e15")) throw new PurchaseError("Total terlalu besar.");
  return { ...result, items };
}

/** Kolom Document dan baris yang sama untuk pesanan dan faktur. */
export function draftData(input: DraftInput, priced: PricedDraft, date: Date) {
  return {
    head: {
      supplierId: input.supplierId,
      warehouseId: input.warehouseId,
      date,
      note: input.note,
      discount: input.discount,
      taxMode: input.taxMode,
      taxRate: input.taxRate,
      subtotal: priced.subtotal,
      tax: priced.tax,
      otherCost: priced.otherCost,
      total: priced.total,
      ...input.accounts,
    },
    lines: input.lines.map((l, i) => ({
      itemId: priced.items[i].itemId,
      itemUnitId: l.itemUnitId,
      qty: l.qty,
      conversion: priced.items[i].conversion,
      price: l.price,
      discount: l.discount,
      discountPerUnit: l.discountPerUnit,
      total: priced.lines[i].net,
      lineNo: i + 1,
      sourceLineId: l.sourceLineId,
      serialNos: l.serials ?? [],
    })),
  };
}

export const storedAccounts = (doc: {
  otherCostSeparate: boolean;
  otherCostFromId: number | null;
  otherCostAccountId: number | null;
  taxAccountId: number | null;
}): DocAccounts => ({
  otherCostSeparate: doc.otherCostSeparate,
  otherCostFromId: doc.otherCostFromId,
  otherCostAccountId: doc.otherCostAccountId,
  taxAccountId: doc.taxAccountId,
});

/** Isian asli dari dokumen yang tersimpan, untuk dihitung ulang saat posting. */
export function storedDraft(
  doc: Prisma.DocumentGetPayload<{ include: { lines: true } }>,
  timezone: string,
): DraftInput {
  if (doc.supplierId === null || doc.warehouseId === null) throw new PurchaseError("Supplier atau gudang belum diisi.");
  return {
    supplierId: doc.supplierId,
    warehouseId: doc.warehouseId,
    date: localDate(doc.date, timezone),
    discount: doc.discount,
    otherCost: doc.otherCost.toFixed(2),
    taxMode: doc.taxMode,
    taxRate: doc.taxRate.toString(),
    accounts: storedAccounts(doc),
    note: doc.note,
    lines: [...doc.lines]
      .sort((a, b) => a.lineNo - b.lineNo)
      .map((l) => ({
        itemUnitId: l.itemUnitId,
        qty: l.qty.toString(),
        price: l.price.toFixed(2),
        discount: l.discount,
        discountPerUnit: l.discountPerUnit?.toFixed(2) ?? null,
        sourceLineId: l.sourceLineId,
        serials: l.serialNos,
      })),
  };
}

type DraftKind = { type: "PURCHASE_ORDER" | "PURCHASE"; label: string; numberCode: string };
export const ORDER: DraftKind = { type: "PURCHASE_ORDER", label: "Pesanan", numberCode: "OB" };
export const INVOICE: DraftKind = { type: "PURCHASE", label: "Faktur", numberCode: "BL" };

/** Kunci dokumen lalu baca isinya; keadaan selalu dibaca setelah kunci didapat. */
export async function lockDraft(tx: Tx, ctx: PurchaseCtx, kind: DraftKind, id: number) {
  await lockDocument(tx, id);
  const doc = await tx.document.findFirst({
    where: { id, type: kind.type, branchId: ctx.branch.id },
    include: { lines: { orderBy: { lineNo: "asc" } } },
  });
  if (!doc) throw new PurchaseError(`${kind.label} tidak ditemukan.`);
  return doc;
}

/**
 * Simpan draf pesanan atau faktur. id null = dokumen baru; kunci yang sama tidak membuat dokumen kedua.
 * extra = kolom tambahan milik jenis dokumen, dihitung setelah isian lolos pemeriksaan.
 */
export async function saveDraft(
  tx: Tx,
  ctx: PurchaseCtx,
  kind: DraftKind,
  p: {
    id: number | null;
    clientKey: string;
    input: DraftInput;
    extra?: (date: Date) => Promise<{ sourceId?: number | null; dueDate?: Date | null; deliveryDate?: Date | null }>;
  },
): Promise<{ id: number; number: string }> {
  const { branch, userId } = ctx;
  if (p.id === null) {
    await advisoryLock(tx, `beli:${p.clientKey}`);
    const twin = await tx.document.findUnique({
      where: { clientKey: p.clientKey },
      select: { id: true, number: true, type: true, branchId: true, userId: true },
    });
    if (twin) {
      if (twin.type !== kind.type || twin.branchId !== branch.id || twin.userId !== userId)
        throw new PurchaseError("Kunci dokumen sudah dipakai, muat ulang halaman.");
      return { id: twin.id, number: twin.number };
    }
  }
  const old = p.id === null ? null : await lockDraft(tx, ctx, kind, p.id);
  if (old && old.status !== "DRAFT")
    throw new PurchaseError(`Hanya ${kind.label.toLowerCase()} draf yang bisa diubah.`);
  guardAccounts(p.input.accounts, old ? storedAccounts(old) : {});
  if (isLimited("potongan")) {
    const lineIds = p.input.lines.flatMap((l) => (l.sourceLineId ? [l.sourceLineId] : []));
    const orders = await tx.document.findMany({
      where: { type: "PURCHASE_ORDER", branchId: branch.id, lines: { some: { id: { in: lineIds } } } },
      include: { lines: true },
    });
    guardDiscounts(
      p.input,
      [...(old ? [old] : []), ...orders].map((d) => storedDraft(d, branch.timezone)),
    );
  }
  if (kind.type === "PURCHASE_ORDER" && hasAccounts(p.input.accounts))
    throw new PurchaseError("Pilihan akun dan biaya lain terpisah hanya ada di faktur.");
  await checkDocAccounts(tx, branch.id, p.input.accounts);
  const date = inputDate(p.input.date, branch.timezone, old?.date);
  const { head, lines } = draftData(p.input, await priceDraft(tx, ctx, p.input), date);
  const data = {
    ...head,
    ...(await p.extra?.(date)),
    ...(p.id !== null && { updatedById: userId }),
    lines: { create: lines },
  };
  const select = { id: true, number: true } as const;
  if (p.id !== null) {
    await tx.documentLine.deleteMany({ where: { documentId: p.id } });
    return tx.document.update({ where: { id: p.id }, data, select });
  }
  const number = await nextNumber(tx, branch, kind.numberCode, date);
  return tx.document.create({
    data: { ...data, number, type: kind.type, status: "DRAFT", branchId: branch.id, userId, clientKey: p.clientKey },
    select,
  });
}

export async function deleteDraft(tx: Tx, ctx: PurchaseCtx, kind: DraftKind, id: number): Promise<void> {
  const doc = await lockDraft(tx, ctx, kind, id);
  if (doc.status !== "DRAFT")
    throw new PurchaseError(`${kind.label} yang sudah diposting tidak bisa dihapus. Batalkan dokumennya.`);
  await tx.documentLine.deleteMany({ where: { documentId: id } });
  await tx.document.delete({ where: { id } });
}

/** Hitung ulang draf yang akan diposting: item, satuan, atau supplier bisa berubah sejak disimpan. */
export async function repriceDraft(
  tx: Tx,
  ctx: PurchaseCtx,
  doc: Prisma.DocumentGetPayload<{ include: { lines: true } }>,
): Promise<PricedDraft> {
  const priced = await priceDraft(tx, ctx, storedDraft(doc, ctx.branch.timezone));
  for (const [i, l] of doc.lines.entries()) {
    if (!priced.items[i].conversion.eq(l.conversion))
      throw new PurchaseError(
        `Item ${priced.items[i].code}: isi satuan berubah sejak draf disimpan. Simpan ulang drafnya.`,
      );
  }
  if (!priced.total.eq(doc.total)) throw new PurchaseError("Total berubah sejak draf disimpan. Simpan ulang drafnya.");
  for (const [i, l] of doc.lines.entries())
    await tx.documentLine.update({ where: { id: l.id }, data: { netTotal: priced.lines[i].goods } });
  return priced;
}

/** Semua perubahan satu dokumen berjalan bergantian. Urutan kunci: faktur/retur, pesanan, stok, lalu nomor. */
export const lockDocument = (tx: Tx, id: number) => advisoryLock(tx, `doc:${id}`);

/** Cara bayar yang dilayani lewat satu bank. DP dan pembelian hanya memakai transfer; faktur penjualan menerima semuanya. */
export const BANK_METHODS = ["TRANSFER", "DEBIT_CARD", "CREDIT_CARD", "QRIS"] as const;
export type MoneyMethod = "CASH" | (typeof BANK_METHODS)[number] | "GIRO"; // GIRO (BG/cek) hanya untuk pelunasan
export type MoneyInput = {
  method: MoneyMethod;
  bankId: number | null;
  reference: string | null;
  amount: string;
  cashAccountId?: number | null; // tunai: akun kas pilihan seperti "Kode Akun" di iPOS; kosong = Setting Perkiraan
};

/** cashAccount = layar ini boleh memilih akun kas untuk tunai (pembelian, retur beli, pembayaran hutang). */
export function parseMoneyInput(
  raw: unknown,
  allowed: readonly MoneyMethod[] = ["CASH", "TRANSFER"],
  opts: { cashAccount?: boolean } = {},
): MoneyInput {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const method = allowed.find((m) => m === r.method);
  if (!method) throw new PurchaseError("Cara bayar tidak dikenal.");
  if (method !== "CASH" && !isId(r.bankId)) throw new PurchaseError("Pilih bank.");
  const amount = readMoney(r.amount, "Jumlah uang");
  if (new D(amount).isZero()) throw new PurchaseError("Jumlah uang harus lebih dari 0.");
  const cashAccountId = method === "CASH" && opts.cashAccount ? readAccount(r.cashAccountId, "Akun kas") : null;
  guardAccounts({ cashAccountId });
  return {
    method,
    amount,
    bankId: method === "CASH" ? null : (r.bankId as number),
    reference: typeof r.reference === "string" ? r.reference.trim().slice(0, 60) || null : null,
    cashAccountId,
  };
}

/** Akun kas atau bank untuk uang keluar dan masuk pembelian. cashAccount = akun tunai dari Setting Perkiraan. */
export async function moneyAccount(tx: Tx, p: MoneyInput, cashAccount: () => Promise<number>): Promise<number> {
  if (p.method === "CASH") return p.cashAccountId ? checkAccount(tx, p.cashAccountId, "cash") : cashAccount();
  const bank = await tx.bank.findUnique({ where: { id: p.bankId ?? 0 } });
  if (!bank || !bank.active) throw new PurchaseError("Bank tidak ditemukan atau nonaktif.");
  if (bank.debitAccountId === null) throw new PurchaseError(`Bank ${bank.name} belum punya akun. Atur di menu Bank.`);
  return bank.debitAccountId;
}

/**
 * Akun pilihan pengguna: harus ada, aktif, bukan akun induk, dan bukan akun hutang, piutang, uang muka, atau persediaan.
 * cash = harus akun kas atau bank; other = tidak boleh akun kas atau bank.
 */
export async function checkAccount(
  tx: Tx,
  id: number,
  kind: "cash" | "other",
  branchId?: number, // diisi = akun kendali cabang ini ditolak
): Promise<number> {
  const a = await tx.account.findUnique({ where: { id } });
  if (!a) throw new PurchaseError("Akun pilihan tidak ditemukan. Muat ulang halaman.");
  const name = `${a.code} ${a.name}`;
  if (a.isGroup) throw new PurchaseError(`Akun ${name} adalah akun induk, pilih akun di bawahnya.`);
  if (!a.active) throw new PurchaseError(`Akun ${name} nonaktif.`);
  if (kind === "cash" && !a.isCashBank) throw new PurchaseError(`Akun ${name} bukan akun kas atau bank.`);
  if (kind === "other" && a.isCashBank) throw new PurchaseError(`Akun ${name} adalah kas atau bank, pilih akun lain.`);
  if (branchId !== undefined) {
    const control = await controlAccounts(tx, branchId);
    if (control.has(id))
      throw new PurchaseError(`Akun ${name} adalah akun ${control.get(id)}, tidak bisa dipilih di sini.`);
  }
  return id;
}

/** Periksa semua akun pilihan dokumen. Dipanggil saat draf disimpan dan sekali lagi saat diposting. */
export async function checkDocAccounts(tx: Tx, branchId: number, a: DocAccounts): Promise<void> {
  if (a.otherCostFromId !== null) await checkAccount(tx, a.otherCostFromId, "cash", branchId);
  if (a.otherCostAccountId !== null) await checkAccount(tx, a.otherCostAccountId, "other", branchId);
  if (a.taxAccountId !== null) await checkAccount(tx, a.taxAccountId, "other", branchId);
}
