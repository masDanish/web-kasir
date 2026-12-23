// Bagian bersama dokumen penjualan back office (pesanan, faktur): isian browser, draf, dan hitung ulang di server.
// Pada baris DRAFT, `discount` hanya berisi diskon MANUAL dan `price` mengikat hanya bila priceManual; sisanya dihitung ulang.
// Saat diposting, `price` dan `discount` diisi nilai yang benar-benar dipakai.
import { Prisma } from "../../generated/prisma/client";
import type { BranchRef } from "../accounting/journal";
import { isLimited } from "../core/limit-scope";
import { advisoryLock } from "../core/lock";
import { netTotals } from "../catalog/pricing";
import { nextNumber } from "../core/numbering";
import { localDate } from "../core/dates";
import { PosError } from "../pos/pos-pricing";
import { readCommissions, readSales } from "../pos/pos-sale";
import { checkAccount, guardAccounts, inputDate, lockDocument } from "../purchase/purchase";
import {
  parseSalesPricing,
  priceSale,
  SalesError,
  type Approved,
  type OrderPrice,
  type PricedSale,
  type SalesPricingInput,
} from "./sales-pricing";

export { SalesError } from "./sales-pricing";

type Tx = Prisma.TransactionClient;

/** canPrice = hak hargajual.update; canDiscount hanya berbeda bila role dibatasi pada harga atau potongan saja. */
export type SalesCtx = { branch: BranchRef; userId: number; canPrice: boolean; canDiscount?: boolean };
export type SalesDraftInput = SalesPricingInput & {
  warehouseId: number;
  date: string; // YYYY-MM-DD menurut zona waktu cabang
  sales: number[]; // maksimal 4, urut
  commissions?: string[]; // searah dengan sales; hanya dipakai sales yang sistem komisinya tidak aktif
  note: string | null;
  storeCost?: string; // faktur: biaya yang ditanggung toko, tidak ditagihkan
  accounts?: SalesAccounts; // hanya faktur; pesanan menolaknya
};
/** Akun pilihan per dokumen (tombol akun kecil di iPOS). null = Setting Perkiraan. */
export type SalesAccounts = {
  discountAccountId: number | null; // potongan nota
  taxAccountId: number | null;
  otherCostAccountId: number | null; // biaya lain dan biaya ditanggung toko
  storeCostFromId: number | null; // kas yang membayar biaya ditanggung toko (kolom otherCostFromId)
};
export const NO_SALES_ACCOUNTS: SalesAccounts = {
  discountAccountId: null,
  taxAccountId: null,
  otherCostAccountId: null,
  storeCostFromId: null,
};
export const hasSalesAccounts = (a: SalesAccounts | undefined) => !!a && Object.values(a).some((v) => v !== null);

function readAccountId(v: unknown, label: string): number | null {
  if (v === undefined || v === null || v === "" || v === 0) return null;
  if (!isId(v)) throw new SalesError(`${label} tidak valid.`);
  return v;
}

export function readSalesAccounts(raw: unknown): SalesAccounts {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  return {
    discountAccountId: readAccountId(r.discountAccountId, "Akun potongan"),
    taxAccountId: readAccountId(r.taxAccountId, "Akun pajak"),
    otherCostAccountId: readAccountId(r.otherCostAccountId, "Akun biaya lain"),
    storeCostFromId: readAccountId(r.storeCostFromId, "Akun pembayar biaya ditanggung toko"),
  };
}

/** Periksa akun pilihan: aktif, bukan induk, bukan akun kendali; kas untuk pembayar biaya, bukan kas untuk lainnya. */
export async function checkSalesAccounts(tx: Tx, branchId: number, a: SalesAccounts): Promise<void> {
  if (a.discountAccountId !== null) await checkAccount(tx, a.discountAccountId, "other", branchId);
  if (a.taxAccountId !== null) await checkAccount(tx, a.taxAccountId, "other", branchId);
  if (a.otherCostAccountId !== null) await checkAccount(tx, a.otherCostAccountId, "other", branchId);
  if (a.storeCostFromId !== null) await checkAccount(tx, a.storeCostFromId, "cash", branchId);
}

export const salesAccountsOf = (doc: {
  discountAccountId: number | null;
  taxAccountId: number | null;
  otherCostAccountId: number | null;
  otherCostFromId: number | null;
}): SalesAccounts => ({
  discountAccountId: doc.discountAccountId,
  taxAccountId: doc.taxAccountId,
  otherCostAccountId: doc.otherCostAccountId,
  storeCostFromId: doc.otherCostFromId,
});
export type SalesKind = { type: "SALES_ORDER" | "SALE"; label: string; numberCode: string; needCustomer: boolean };
export const SALES_INVOICE: SalesKind = { type: "SALE", label: "Faktur", numberCode: "JL", needCustomer: false };
export const SALES_ORDER: SalesKind = { type: "SALES_ORDER", label: "Pesanan", numberCode: "OJ", needCustomer: true };

const isId = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0 && v <= 2147483647;

export function parseSalesDraft(raw: unknown): SalesDraftInput {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  if (!isId(r.warehouseId)) throw new SalesError("Pilih gudang.");
  if (typeof r.date !== "string") throw new SalesError("Tanggal tidak valid.");
  const sales = readSales(r.sales);
  const storeCost = r.storeCost || "0";
  if (typeof storeCost !== "string" || !/^\d{1,12}(\.\d{1,2})?$/.test(storeCost))
    throw new SalesError("Biaya ditanggung toko tidak valid (angka, maksimal 2 desimal).");
  return {
    ...parseSalesPricing(raw),
    warehouseId: r.warehouseId,
    date: r.date,
    sales,
    commissions: readCommissions(r.commissions, sales.length),
    note: typeof r.note === "string" ? r.note.trim().slice(0, 200) || null : null,
    storeCost,
    accounts: readSalesAccounts(r.accounts),
  };
}

const include = {
  lines: { orderBy: { lineNo: "asc" } },
  sales: { orderBy: { position: "asc" } },
} as const satisfies Prisma.DocumentInclude;
export type SalesDoc = Prisma.DocumentGetPayload<{ include: typeof include }>;

/** Kunci dokumen lalu baca isinya; keadaan selalu dibaca setelah kunci didapat. */
export async function lockSales(tx: Tx, ctx: Pick<SalesCtx, "branch">, kind: SalesKind, id: number): Promise<SalesDoc> {
  await lockDocument(tx, id);
  const doc = await tx.document.findFirst({ where: { id, type: kind.type, branchId: ctx.branch.id }, include });
  if (!doc) throw new SalesError(`${kind.label} tidak ditemukan.`);
  return doc;
}

/** Isian asli dari draf yang tersimpan. */
export function storedSalesDraft(doc: SalesDoc, timezone: string): SalesDraftInput {
  if (doc.warehouseId === null) throw new SalesError("Gudang belum diisi.");
  return {
    customerId: doc.customerId,
    warehouseId: doc.warehouseId,
    date: localDate(doc.date, timezone),
    sales: doc.sales.map((s) => s.salespersonId),
    commissions: doc.sales.map((s) => s.commission.toFixed(2)),
    discount: doc.discount,
    otherCost: doc.otherCost.toFixed(2),
    taxMode: doc.taxMode,
    taxRate: doc.taxRate.toString(),
    note: doc.note,
    storeCost: doc.storeCost.toFixed(2),
    accounts: salesAccountsOf(doc),
    lines: doc.lines.map((l) => ({
      itemUnitId: l.itemUnitId,
      qty: l.qty.toString(),
      price: l.priceManual ? l.price.toFixed(2) : null,
      discount: l.discount,
      discountPerUnit: l.discountPerUnit?.toFixed(2) ?? null,
      sourceLineId: l.sourceLineId,
      serials: l.serialNos,
    })),
  };
}

/** Tolak komisi yang diketik role yang komisinya dikunci, kecuali sama dengan yang sudah tersimpan untuk sales itu. */
export function guardCommissions(
  input: { sales: number[]; commissions?: string[] },
  old: { sales: { salespersonId: number; commission: Prisma.Decimal }[] } | null = null,
): void {
  if (!isLimited("komisi")) return;
  input.sales.forEach((id, i) => {
    const value = new Prisma.Decimal(input.commissions?.[i] ?? "0");
    const saved = old?.sales.find((s) => s.salespersonId === id)?.commission ?? 0;
    if (!value.isZero() && !value.eq(saved)) throw new SalesError("Role Anda tidak boleh mengisi komisi sales.");
  });
}

async function checkHeader(tx: Tx, ctx: SalesCtx, kind: SalesKind, input: SalesDraftInput) {
  if (kind.needCustomer && input.customerId === null) throw new SalesError("Pilih pelanggan.");
  const warehouse = await tx.warehouse.findFirst({
    where: { id: input.warehouseId, branchId: ctx.branch.id },
    select: { name: true, active: true },
  });
  if (!warehouse) throw new SalesError("Gudang tidak ditemukan atau bukan milik cabang ini.");
  if (!warehouse.active) throw new SalesError(`Gudang ${warehouse.name} nonaktif.`);
  if ((await tx.salesperson.count({ where: { id: { in: input.sales }, active: true } })) !== input.sales.length)
    throw new SalesError("Sales tidak ditemukan atau nonaktif.");
  if (kind.type === "SALES_ORDER" && hasSalesAccounts(input.accounts))
    throw new SalesError("Pesanan memakai akun dari Setting Perkiraan; akun dipilih di fakturnya.");
  await checkSalesAccounts(tx, ctx.branch.id, input.accounts ?? NO_SALES_ACCOUNTS);
}

const orderPrices = (order: SalesDoc | null): Map<number, OrderPrice> | undefined =>
  order ? new Map(order.lines.map((l) => [l.id, l])) : undefined;

/**
 * Simpan draf. id null = dokumen baru; kunci yang sama tidak membuat dokumen kedua.
 * extra = data milik satu jenis dokumen, dijalankan setelah dokumen dikunci: pesanan asal (sudah dikunci) dan jatuh tempo
 * faktur, atau tanggal kirim pesanan.
 */
export async function saveSalesDraft(
  tx: Tx,
  ctx: SalesCtx,
  kind: SalesKind,
  p: {
    id: number | null;
    clientKey: string;
    input: SalesDraftInput;
    extra?: (
      date: Date,
    ) => Promise<{ order: SalesDoc | null; dueDate: Date } | { order?: null; deliveryDate: Date | null }>;
  },
): Promise<{ id: number; number: string }> {
  const { branch, userId } = ctx;
  const approved: Approved = { discounts: [], lines: [] };
  let before: SalesDoc | null = null;
  if (p.id === null) {
    await advisoryLock(tx, `jual:${p.clientKey}`);
    const twin = await tx.document.findUnique({
      where: { clientKey: p.clientKey },
      select: { id: true, number: true, type: true, branchId: true, userId: true },
    });
    if (twin) {
      if (twin.type !== kind.type || twin.branchId !== branch.id || twin.userId !== userId)
        throw new SalesError("Kunci dokumen sudah dipakai, muat ulang halaman.");
      return { id: twin.id, number: twin.number };
    }
  } else {
    const old = await lockSales(tx, ctx, kind, p.id);
    if (old.status !== "DRAFT") throw new SalesError(`Hanya ${kind.label.toLowerCase()} draf yang bisa diubah.`);
    before = old;
    // harga khusus yang dulu diisi pemegang hak tidak hilang saat draf diubah pengguna lain, selama pelanggannya sama
    const stored = storedSalesDraft(old, branch.timezone);
    if (stored.customerId === p.input.customerId) {
      approved.discounts.push(stored.discount);
      approved.lines.push(...stored.lines);
    }
  }
  const { input } = p;
  const date = inputDate(input.date, branch.timezone, before?.date);
  guardAccounts(input.accounts ?? {}, before ? salesAccountsOf(before) : {});
  guardCommissions(input, before);
  await checkHeader(tx, ctx, kind, input);
  const extra = await p.extra?.(date);
  if (extra?.order) approved.discounts.push(extra.order.discount); // diskon nota pesanan boleh ikut ke faktur
  const priced = await priceSale(tx, input, {
    timezone: branch.timezone,
    at: date,
    canPrice: ctx.canPrice,
    canDiscount: ctx.canDiscount,
    approved,
    round: kind.type === "SALE",
    menu: kind.type === "SALE" ? "SALE" : "ORDER",
    orderLines: orderPrices(extra?.order ?? null),
  });
  const data = {
    ...(extra && "dueDate" in extra ? { sourceId: extra.order?.id ?? null, dueDate: extra.dueDate } : {}),
    ...(extra && "deliveryDate" in extra ? { deliveryDate: extra.deliveryDate } : {}),
    customerId: input.customerId,
    warehouseId: input.warehouseId,
    date,
    note: input.note,
    discount: input.discount,
    taxMode: input.taxMode,
    taxRate: input.taxRate,
    subtotal: priced.subtotal,
    tax: priced.tax,
    otherCost: priced.otherCost,
    storeCost: kind.type === "SALE" ? (input.storeCost ?? "0") : "0",
    discountAccountId: input.accounts?.discountAccountId ?? null,
    taxAccountId: input.accounts?.taxAccountId ?? null,
    otherCostAccountId: input.accounts?.otherCostAccountId ?? null,
    otherCostFromId: input.accounts?.storeCostFromId ?? null,
    ...(p.id !== null && { updatedById: userId }),
    rounding: priced.rounding,
    total: priced.total,
    lines: {
      create: priced.lines.map((l, i) => ({
        lineNo: i + 1,
        itemId: l.itemId,
        itemUnitId: l.itemUnitId,
        qty: l.qty,
        conversion: l.conversion,
        price: l.unitPrice,
        total: l.net,
        priceManual: input.lines[i].price !== null,
        discount: input.lines[i].discount,
        discountPerUnit: input.lines[i].discountPerUnit ?? null, // draf: hanya potongan manual
        sourceLineId: input.lines[i].sourceLineId,
        serialNos: kind.type === "SALE" ? l.serials : [], // pesanan belum memegang barangnya
      })),
    },
    // komisi baru dihitung saat faktur diposting; di draf kolomnya memuat nilai yang diketik
    sales: {
      create: input.sales.map((salespersonId, i) => ({
        salespersonId,
        position: i + 1,
        commission: input.commissions?.[i] ?? "0",
      })),
    },
  };
  const select = { id: true, number: true } as const;
  if (p.id !== null) {
    await clearDraft(tx, p.id);
    return tx.document.update({ where: { id: p.id }, data, select });
  }
  const number = await nextNumber(tx, branch, kind.numberCode, date);
  return tx.document.create({
    data: { ...data, number, type: kind.type, status: "DRAFT", branchId: branch.id, userId, clientKey: p.clientKey },
    select,
  });
}

async function clearDraft(tx: Tx, documentId: number) {
  await tx.documentLine.deleteMany({ where: { documentId } });
  await tx.documentSales.deleteMany({ where: { documentId } });
}

export async function deleteSalesDraft(tx: Tx, ctx: SalesCtx, kind: SalesKind, id: number): Promise<void> {
  const doc = await lockSales(tx, ctx, kind, id);
  if (doc.status !== "DRAFT")
    throw new SalesError(`${kind.label} yang sudah diposting tidak bisa dihapus. Batalkan dokumennya.`);
  await clearDraft(tx, id);
  await tx.document.delete({ where: { id } });
}

const discountText = (l: { discountTiers: string[] }) =>
  l.discountTiers.some((t) => Number(t) > 0) ? l.discountTiers.join("+") : null;

/**
 * Harga dan diskon yang berlaku untuk draf saat ini, termasuk promo dan diskon otomatis yang belum tersimpan di barisnya.
 * problem terisi bila draf tidak bisa diposting apa adanya; saat itu `lines` memakai angka yang tersimpan.
 */
export async function previewSalesDraft(db: Tx, timezone: string, doc: SalesDoc, order: SalesDoc | null = null) {
  const saved = doc.lines.map((l) => ({
    price: l.price,
    discount: l.discount,
    discountPerUnit: l.discountPerUnit,
    total: l.total,
  }));
  try {
    const priced = await priceSale(db, storedSalesDraft(doc, timezone), {
      timezone,
      at: doc.date,
      canPrice: true,
      round: doc.type === "SALE",
      menu: doc.type === "SALE" ? "SALE" : "ORDER",
      orderLines: orderPrices(order),
    });
    if (!priced.total.eq(doc.total))
      return {
        lines: saved,
        problem: `Harga atau promo berubah sejak draf disimpan: total ${doc.total.toFixed(2)} menjadi ${priced.total.toFixed(2)}. Ubah, lalu simpan ulang drafnya.`,
      };
    return {
      lines: priced.lines.map((l) => ({
        price: l.unitPrice,
        discount: discountText(l),
        discountPerUnit: l.discountPerUnit,
        total: l.net,
      })),
      problem: null,
    };
  } catch (e) {
    if (e instanceof PosError) return { lines: saved, problem: e.message };
    throw e;
  }
}

/**
 * Hitung ulang draf yang akan diposting, lalu kunci harga dan diskon yang dipakai ke tiap baris.
 * Bila harga master atau promo berubah sehingga totalnya lain, posting ditolak supaya pengguna melihat angka barunya dulu.
 */
export async function settleSalesDraft(
  tx: Tx,
  ctx: SalesCtx,
  kind: SalesKind,
  doc: SalesDoc,
  order: SalesDoc | null = null,
): Promise<PricedSale> {
  const input = storedSalesDraft(doc, ctx.branch.timezone);
  await checkHeader(tx, ctx, kind, input);
  // hak harga manual sudah diperiksa saat draf disimpan
  const priced = await priceSale(tx, input, {
    timezone: ctx.branch.timezone,
    at: doc.date,
    canPrice: true,
    round: kind.type === "SALE",
    menu: kind.type === "SALE" ? "SALE" : "ORDER",
    orderLines: orderPrices(order),
  });
  doc.lines.forEach((l, i) => {
    if (!priced.lines[i].conversion.eq(l.conversion))
      throw new SalesError(
        `Item ${priced.lines[i].code}: isi satuan berubah sejak draf disimpan. Simpan ulang drafnya.`,
      );
  });
  if (!priced.total.eq(doc.total)) {
    throw new SalesError(
      `Harga atau promo berubah sejak draf disimpan: total ${doc.total.toFixed(2)} menjadi ${priced.total.toFixed(2)}. Simpan ulang drafnya.`,
    );
  }
  const netTotal = netTotals(priced);
  // potongan grup per faktur diberikan otomatis, jadi baru tersimpan di sini
  if (priced.discount !== doc.discount || !priced.rounding.eq(doc.rounding))
    await tx.document.update({
      where: { id: doc.id },
      data: { discount: priced.discount, rounding: priced.rounding },
    });
  for (const [i, l] of priced.lines.entries()) {
    await tx.documentLine.update({
      where: { id: doc.lines[i].id },
      data: {
        price: l.unitPrice,
        discount: discountText(l),
        discountPerUnit: l.discountPerUnit,
        total: l.net,
        netTotal: netTotal[i],
        salesCommission: l.salesCommission,
      },
    });
  }
  return priced;
}
