// Hitungan pesanan dan faktur penjualan (back office). Harga, promo, dan diskon otomatis memakai priceCart milik kasir,
// jadi kasir dan penjualan selalu menghasilkan angka yang sama. Tambahan di sini: harga manual, harga pesanan, dan biaya lain.
// Aturan sementara (belum terverifikasi di iPOS): harga dan diskon hanya bisa diketik pemegang hak hargajual.update;
// faktur dari pesanan memakai harga dan diskon pesanan; biaya lain ditagihkan ke pelanggan tanpa pajak.
import { Prisma } from "../../generated/prisma/client";
import { parseCart, PosError, priceCart, type PricedCart, type PricedLine } from "../pos/pos-pricing";
import { splitTotals, type TaxMode } from "../catalog/pricing";

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;
type Db = Prisma.TransactionClient;

/** Kesalahan penjualan yang aman ditampilkan. Turunan PosError karena mesin harga dan stok kasir melempar PosError. */
export class SalesError extends PosError {}

export type SalesLine = {
  itemUnitId: number;
  qty: string;
  price: string | null; // harga manual; null = dari pesanan atau master
  discount: string | null; // diskon manual; null = dari pesanan atau otomatis, "0" = sengaja tanpa diskon
  discountPerUnit?: string | null; // potongan manual Rp per satuan yang dijual (Detail Item di iPOS); hanya bila discount null
  sourceLineId: number | null; // faktur: baris pesanan asal
  serials?: string[]; // faktur: boleh belum lengkap selama draf
};
export type SalesPricingInput = {
  customerId: number | null;
  lines: SalesLine[];
  discount: string | null;
  otherCost: string;
  taxMode: TaxMode;
  taxRate: string;
};

const TAX_MODES: TaxMode[] = ["NONE", "EXCLUDE", "INCLUDE"];
const MONEY = /^\d{1,12}(\.\d{1,2})?$/;

/** Periksa barang, harga manual, diskon, pajak, dan biaya dari browser. Field lain (misalnya total) sengaja dibuang. */
export function parseSalesPricing(raw: unknown): SalesPricingInput {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  if (!Array.isArray(r.lines) || r.lines.length === 0) throw new SalesError("Belum ada barang.");
  const cart = parseCart(raw); // satuan, jumlah, diskon, pelanggan, dan batas jumlah baris
  const taxMode = TAX_MODES.find((m) => m === r.taxMode);
  if (!taxMode) throw new SalesError("Cara pajak tidak dikenal.");
  const taxRate = taxMode === "NONE" ? "0" : r.taxRate;
  if (typeof taxRate !== "string" || !/^\d{1,3}(\.\d{1,2})?$/.test(taxRate) || new D(taxRate).gt(100))
    throw new SalesError("Tarif pajak harus 0 sampai 100.");
  const otherCost = r.otherCost || "0";
  if (typeof otherCost !== "string" || !MONEY.test(otherCost))
    throw new SalesError("Biaya lain tidak valid (angka, maksimal 2 desimal).");

  const lines = cart.lines.map((l, i): SalesLine => {
    const x = (r.lines as Record<string, unknown>[])[i];
    const price = x.price ?? null;
    if (price !== null && (typeof price !== "string" || !MONEY.test(price)))
      throw new SalesError(`Baris ${i + 1}: harga tidak valid (angka, maksimal 2 desimal).`);
    const source = x.sourceLineId ?? null;
    if (
      source !== null &&
      (typeof source !== "number" || !Number.isSafeInteger(source) || source <= 0 || source > 2147483647)
    )
      throw new SalesError(`Baris ${i + 1}: baris pesanan tidak valid.`);
    const nominal = x.discountPerUnit ?? null;
    if (nominal !== null && (typeof nominal !== "string" || !MONEY.test(nominal)))
      throw new SalesError(`Baris ${i + 1}: potongan Rp tidak valid (angka, maksimal 2 desimal).`);
    if (nominal !== null && l.discount !== null)
      throw new SalesError(`Baris ${i + 1}: isi potongan persen atau potongan Rp, salah satu saja.`);
    return {
      itemUnitId: l.itemUnitId,
      qty: l.qty,
      price,
      discount: l.discount,
      discountPerUnit: nominal,
      sourceLineId: source,
      serials: l.serials,
    };
  });
  return { customerId: cart.customerId, lines, discount: cart.discount, otherCost, taxMode, taxRate };
}

/** Harga atau diskon manual yang sudah disetujui sebelumnya (draf yang tersimpan, atau pesanan asal). */
export type Approved = {
  discounts: (string | null)[];
  lines: { itemUnitId: number; price: string | null; discount: string | null; discountPerUnit?: string | null }[];
};
export type OrderPrice = { itemUnitId: number; price: Dec; discount: string | null; discountPerUnit: Dec | null };

export type PricedSalesLine = PricedLine & {
  goods: Dec; // setelah diskon nota, tanpa pajak, tanpa biaya lain
  tax: Dec; // bagian pajak baris ini; jumlah goods + tax semua baris + biaya lain = total
};
export type PricedSale = Omit<PricedCart, "lines"> & { otherCost: Dec; lines: PricedSalesLine[] };

const sameMoney = (a: string | null, b: string | null) => (a === null || b === null ? a === b : new D(a).eq(b));

/** Tolak harga atau diskon manual dari pengguna tanpa hak, kecuali nilainya sama dengan yang sudah disetujui. */
function checkRight(
  input: SalesPricingInput,
  approved: Approved | undefined,
  may: { price: boolean; discount: boolean },
) {
  if (!may.discount && input.discount !== null && !approved?.discounts.includes(input.discount))
    throw new SalesError("Anda tidak punya hak mengubah diskon nota.");
  input.lines.forEach((l, i) => {
    const known = approved?.lines.filter((a) => a.itemUnitId === l.itemUnitId) ?? [];
    if (!may.price && l.price !== null && !known.some((a) => sameMoney(a.price, l.price)))
      throw new SalesError(`Baris ${i + 1}: Anda tidak punya hak mengubah harga.`);
    if (may.discount) return;
    if (l.discount !== null && !known.some((a) => a.discount === l.discount))
      throw new SalesError(`Baris ${i + 1}: Anda tidak punya hak mengubah diskon.`);
    if (
      (l.discountPerUnit ?? null) !== null &&
      !known.some((a) => sameMoney(a.discountPerUnit ?? null, l.discountPerUnit!))
    )
      throw new SalesError(`Baris ${i + 1}: Anda tidak punya hak mengubah potongan.`);
  });
}

/**
 * Hitung satu pesanan atau faktur dari data database. Hasil `lines` searah dengan `input.lines`.
 * at = tanggal dokumen, menentukan promo yang berlaku. orderLines = harga baris pesanan asal menurut id barisnya.
 */
export async function priceSale(
  db: Db,
  input: SalesPricingInput,
  ctx: {
    timezone: string;
    at: Date;
    canPrice: boolean;
    canDiscount?: boolean; // kosong = sama dengan canPrice
    approved?: Approved;
    orderLines?: Map<number, OrderPrice>;
    round?: boolean;
    menu: "ORDER" | "SALE"; // cara harga dari Pengaturan Umum, bila menyala
  },
): Promise<PricedSale> {
  checkRight(input, ctx.approved, { price: ctx.canPrice, discount: ctx.canDiscount ?? ctx.canPrice });
  const lines = input.lines.map((l, i) => {
    const order = l.sourceLineId === null ? null : ctx.orderLines?.get(l.sourceLineId);
    if (order === undefined) throw new SalesError(`Baris ${i + 1}: baris pesanan tidak ditemukan.`);
    const manual = l.discountPerUnit ?? null;
    if (order === null)
      return {
        itemUnitId: l.itemUnitId,
        qty: l.qty,
        price: l.price,
        discount: l.discount,
        discountPerUnit: manual,
        serials: l.serials,
      };
    if (order.itemUnitId !== l.itemUnitId)
      throw new SalesError(`Baris ${i + 1}: item atau satuan berbeda dengan pesanan.`);
    // pesanan tanpa diskon tetap tanpa diskon, walau sekarang ada promo; potongan nominal pesanan ikut terbawa
    const nominal =
      manual !== null ? new D(manual) : l.discount === null && order.discount === null ? order.discountPerUnit : null;
    return {
      itemUnitId: l.itemUnitId,
      qty: l.qty,
      serials: l.serials,
      price: l.price ?? order.price.toFixed(2),
      discount: manual !== null ? null : (l.discount ?? order.discount ?? (nominal ? null : "0")),
      discountPerUnit: nominal?.toFixed(2) ?? null,
    };
  });
  const cart = await priceCart(
    db,
    { customerId: input.customerId, discount: input.discount, lines },
    {
      timezone: ctx.timezone,
      at: ctx.at,
      canDiscount: true,
      taxMode: input.taxMode,
      taxRate: input.taxRate,
      otherCost: input.otherCost,
      round: ctx.round,
      menu: ctx.menu,
      groupInvoiceDiscount: !ctx.orderLines, // faktur dari pesanan memakai diskon nota pesanannya
    },
  );
  cart.lines.forEach((l, i) => {
    // stok disimpan 4 desimal: lebih halus dari itu jumlah keluar dan jumlah retur tidak lagi cocok
    if (!l.baseQty.eq(l.baseQty.toDecimalPlaces(4)))
      throw new SalesError(`Baris ${i + 1}: jumlah dalam satuan dasar lebih dari 4 angka desimal.`);
  });
  input.lines.forEach((l, i) => {
    if (l.discountPerUnit && new D(l.discountPerUnit).gt(cart.lines[i].unitPrice))
      throw new SalesError(`Baris ${i + 1}: potongan Rp melebihi harga.`);
  });
  if (cart.total.gte("1e15")) throw new SalesError("Total terlalu besar.");
  const parts = splitTotals(
    cart.lines.map((l) => l.net),
    cart,
    input.taxMode,
  );
  return { ...cart, otherCost: new D(input.otherCost), lines: cart.lines.map((l, i) => ({ ...l, ...parts[i] })) };
}
