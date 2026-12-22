// Harga keranjang kasir. Browser hanya mengirim satuan dan jumlah; harga, promo, dan diskon otomatis selalu dibaca
// dari database di sini. Diskon manual hanya untuk penjualan back office (`canDiscount`), layar kasir selalu ditolak.
import { generalOf, type PriceMenu } from "../core/app-settings";
import { Prisma } from "../../generated/prisma/client";
import { checkDiscount } from "../catalog/discount";
import { baseUnitOf } from "../catalog/item";
import {
  computeLine,
  computeTotals,
  pickGroupItemDiscount,
  scalePrices,
  type LineResult,
  type PriceMode,
  type PriceRow,
  type TaxMode,
  type Totals,
} from "../catalog/pricing";
import { localParts, pickPromoDiscount, promoLineFilter } from "../catalog/promo";
import { readSerials } from "../stock/serial";

const D = Prisma.Decimal;
type Db = Prisma.TransactionClient;

/** Kesalahan kasir yang aman ditampilkan ke pengguna. */
export class PosError extends Error {}

export const MAX_LINES = 200;

export type CartLine = {
  itemUnitId: number;
  qty: string; // satuan transaksi
  discount: string | null; // diskon manual; null = otomatis, "0" = sengaja tanpa diskon
  price?: string | null; // harga manual, hanya dari penjualan back office; parseCart tidak pernah mengisinya
  // potongan nominal per satuan yang sudah terikat, misalnya dari baris pesanan; parseCart tidak pernah mengisinya
  discountPerUnit?: string | null;
  serials?: string[]; // boleh belum lengkap; mesin stok menolaknya saat barang keluar
};
export type Cart = { customerId: number | null; discount: string | null; lines: CartLine[] };

const isId = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0 && v <= 2147483647;

function readDiscount(v: unknown, where: string): string | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v !== "string") throw new PosError(`${where}: diskon tidak valid.`);
  const text = v.replace(/\s+/g, "");
  const bad = checkDiscount(text);
  if (bad) throw new PosError(`${where}: ${bad}`);
  return text || null;
}

/** Periksa bentuk keranjang dari browser. Field lain (misalnya harga) sengaja dibuang. */
export function parseCart(raw: unknown): Cart {
  if (typeof raw !== "object" || raw === null) throw new PosError("Keranjang tidak valid.");
  const c = raw as Record<string, unknown>;
  if (!Array.isArray(c.lines) || c.lines.length === 0) throw new PosError("Keranjang masih kosong.");
  if (c.lines.length > MAX_LINES) throw new PosError(`Maksimal ${MAX_LINES} baris per nota.`);
  const customerId = c.customerId ?? null;
  if (customerId !== null && !isId(customerId)) throw new PosError("Pelanggan tidak valid.");

  const lines = c.lines.map((x: unknown, i): CartLine => {
    const where = `Baris ${i + 1}`;
    if (typeof x !== "object" || x === null) throw new PosError(`${where}: tidak valid.`);
    const l = x as Record<string, unknown>;
    if (!isId(l.itemUnitId)) throw new PosError(`${where}: satuan tidak valid.`);
    // hanya teks: angka JavaScript adalah float
    if (typeof l.qty !== "string" || !/^\d{1,9}(\.\d{1,4})?$/.test(l.qty) || new D(l.qty).isZero()) {
      throw new PosError(`${where}: jumlah harus lebih dari 0, maksimal 4 angka desimal.`);
    }
    return {
      itemUnitId: l.itemUnitId,
      qty: l.qty,
      discount: readDiscount(l.discount, where),
      serials: readSerials(l.serials, where, PosError),
    };
  });
  return { customerId, discount: readDiscount(c.discount, "Diskon nota"), lines };
}

export type PricedLine = LineResult & {
  itemId: number;
  itemUnitId: number;
  code: string;
  name: string;
  type: "GOODS" | "SERVICE" | "ASSEMBLY" | "NON_INVENTORY";
  unitName: string;
  qty: Prisma.Decimal;
  conversion: Prisma.Decimal;
  salesCommission: Prisma.Decimal; // komisi sales per satuan ini
  serials: string[];
  noPoints: boolean; // item yang tidak mendapat poin
};
export type PricedCart = Totals & {
  customerId: number | null;
  discount: string | null;
  taxMode: TaxMode;
  taxRate: Prisma.Decimal;
  lines: PricedLine[];
};

type PriceList = { level: number; minQty: Prisma.Decimal; price: Prisma.Decimal }[];

/**
 * Daftar harga milik satu satuan. Mode SINGLE menyimpan harga hanya di satuan dasar, satuan lain dikali konversi.
 * mode = cara harga dari Pengaturan Umum; satuan yang belum punya harga sendiri memakai harga satuan dasar dikali konversi.
 */
export function pricesOfUnit(
  item: { priceMode: PriceMode; units: { id: number; conversion: Prisma.Decimal; prices: PriceList }[] },
  itemUnitId: number,
  mode: PriceMode = item.priceMode,
): PriceRow[] {
  const unit = item.units.find((u) => u.id === itemUnitId);
  if (!unit) return [];
  const scaled = () => scalePrices(baseUnitOf(item.units)?.prices ?? [], unit.conversion);
  if (mode === "SINGLE") return scaled();
  if (mode === item.priceMode) return unit.prices; // tanpa pengaturan: seperti sebelumnya
  return unit.prices.length === 0 ? scaled() : unit.prices;
}

/** Hitung seluruh keranjang dari data database. Hasil `lines` searah dengan `cart.lines`. */
export async function priceCart(
  db: Db,
  cart: Cart,
  ctx: {
    timezone: string;
    at: Date;
    canDiscount: boolean;
    taxMode?: TaxMode;
    taxRate?: Prisma.Decimal | string;
    otherCost?: string;
    /** true = total dibulatkan menurut Pengaturan Umum (nota kasir dan faktur, bukan pesanan atau retur) */
    round?: boolean;
    /** false = potongan grup per faktur tidak diberikan otomatis, misalnya faktur dari pesanan yang harganya sudah terkunci */
    groupInvoiceDiscount?: boolean;
    /** menu yang menghitung (bawaan kasir); menentukan cara harga bila Pengaturan Umum "Penentuan harga jual" menyala */
    menu?: PriceMenu;
  },
): Promise<PricedCart> {
  const general = await generalOf(db);
  const settingMode = general.priceFromSettings ? general.priceModes[ctx.menu ?? "POS"] : null;
  if (!ctx.canDiscount && (cart.discount !== null || cart.lines.some((l) => l.discount !== null))) {
    throw new PosError(
      "Diskon tidak bisa diisi di kasir, hanya lewat menu Item, Grup Pelanggan, atau Promo. Muat ulang halaman kasir.",
    );
  }
  if (!ctx.canDiscount && cart.lines.some((l) => (l.price ?? null) !== null))
    throw new PosError("Anda tidak punya hak mengubah harga.");
  if (!ctx.canDiscount && cart.lines.some((l) => (l.discountPerUnit ?? null) !== null))
    throw new PosError("Potongan nominal hanya dari promo.");

  const customer =
    cart.customerId === null
      ? null
      : await db.customer.findUnique({ where: { id: cart.customerId }, include: { group: true } });
  if (cart.customerId !== null && !customer) throw new PosError("Pelanggan tidak ditemukan.");
  if (customer && !customer.active) throw new PosError(`Pelanggan ${customer.name} nonaktif.`);
  const groupId = customer?.groupId ?? null;
  // tipe potongan pelanggan menentukan dari mana potongan grupnya, hanya salah satu (dicoba di iPOS 4.0.9.0)
  const kind = customer?.discountType;
  const groupDiscount = customer?.group?.discount ?? null;
  const invoiceDiscount =
    cart.discount ??
    (kind === "GROUP_INVOICE" && (ctx.groupInvoiceDiscount ?? true) && Number(groupDiscount) !== 0
      ? groupDiscount
      : null);

  const rows = await db.itemUnit.findMany({
    where: { id: { in: [...new Set(cart.lines.map((l) => l.itemUnitId))] } },
    include: {
      unit: true,
      item: {
        include: { units: { include: { prices: true } }, groupDiscounts: { where: { groupId: groupId ?? -1 } } },
      },
    },
  });
  const byUnit = new Map(rows.map((r) => [r.id, r]));
  // promo per item, per jenis, atau per merek dari item-item di keranjang
  const lineFilter = promoLineFilter([...new Map(rows.map((r) => [r.item.id, r.item])).values()]);
  const promos = await db.promo.findMany({
    where: { active: true, items: { some: lineFilter } },
    include: { items: { where: lineFilter } },
  });
  const now = localParts(ctx.at, ctx.timezone);

  const lines = cart.lines.map((l, i): PricedLine => {
    const row = byUnit.get(l.itemUnitId);
    if (!row) throw new PosError(`Baris ${i + 1}: satuan item tidak ditemukan.`);
    const { item } = row;
    if (!item.active) throw new PosError(`Item ${item.code} nonaktif.`);
    if (!item.forSale) throw new PosError(`Item ${item.code} tidak untuk dijual.`);
    if (!item.useSerial && l.serials?.length) throw new PosError(`Item ${item.code} tidak memakai nomor seri.`);

    const manual = l.price ?? null;
    const promo = pickPromoDiscount(promos, item, row.id, now);
    let result: LineResult;
    try {
      result = computeLine({
        qty: l.qty,
        conversion: row.conversion,
        priceMode: manual === null ? (settingMode ?? item.priceMode) : "SINGLE",
        prices:
          manual === null
            ? pricesOfUnit(item, row.id, settingMode ?? item.priceMode)
            : [{ level: 1, minQty: "0", price: manual }],
        level: customer?.group?.priceLevel ?? 1,
        discounts: [
          { source: "MANUAL", discount: l.discount, amount: l.discount === null ? l.discountPerUnit : null },
          { source: "PROMO", discount: promo?.discount, amount: promo?.amount },
          {
            source: "GROUP_ITEM",
            discount: kind === "ITEM_LIST" ? pickGroupItemDiscount(item.groupDiscounts, groupId, l.qty) : null,
          },
          { source: "GROUP", discount: kind === "GROUP_LINE" ? groupDiscount : null },
          { source: "ITEM", discount: item.discount },
        ],
      });
    } catch (e) {
      throw new PosError(`Item ${item.code}: ${(e as Error).message}`);
    }
    return {
      ...result,
      itemId: item.id,
      itemUnitId: row.id,
      code: item.code,
      name: item.name,
      type: item.type,
      unitName: row.unit.name,
      qty: new D(l.qty),
      conversion: row.conversion,
      salesCommission: row.salesCommission,
      serials: l.serials ?? [],
      noPoints: item.noPoints,
    };
  });

  const taxMode = ctx.taxMode ?? "NONE";
  const taxRate = new D(taxMode === "NONE" ? 0 : (ctx.taxRate ?? 0));
  const totals = computeTotals({
    nets: lines.map((l) => l.net),
    discount: invoiceDiscount,
    otherCost: ctx.otherCost,
    taxMode,
    taxRate,
    roundTo: ctx.round ? general.roundTo : 0,
  });
  return { ...totals, customerId: cart.customerId, discount: invoiceDiscount, taxMode, taxRate, lines };
}
