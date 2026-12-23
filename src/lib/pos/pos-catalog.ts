// Data yang dibaca layar kasir: pencarian item bergambar dan hitungan keranjang beserta peringatan stok.
import { Prisma, type CommissionSystem } from "../../generated/prisma/client";
import { commissionText } from "../sales/commission";
import { itemExtra, rowsPerUnit, searchItems } from "../catalog/item-search";
import { pricesOfUnit, priceCart, type Cart, type PricedCart } from "./pos-pricing";
import { stockNeeds } from "../sales/sale-goods";
import { discountLabel, pickUnitPrice, splitTotals, type TaxMode } from "../catalog/pricing";
import { generalOf } from "../core/app-settings";
import { prisma } from "../core/prisma";
import { SERIAL_STATUS } from "../stock/serial";

const D = Prisma.Decimal;

export type PosUnit = { id: number; name: string; conversion: string; price: string | null }; // price: harga umum untuk 1 satuan
export type PosItem = {
  itemId: number;
  code: string;
  name: string;
  imageVersion: number | null;
  units: PosUnit[];
  unitId: number; // satuan yang dipindai, atau satuan dasar
  stock: string | null; // satuan dasar; null = bukan barang berstok
  exact: boolean; // barcode atau kode persis: langsung masuk keranjang
  blocked: string | null; // alasan item tidak bisa dijual
  useSerial: boolean;
  serial: string | null; // nomor seri yang dipindai; langsung dipakai untuk baris itu
  extra: string; // merek dan keterangan menurut Pengaturan Umum
};

const CATALOG = 24;

/** Cari item yang boleh dijual. Kata kosong = daftar awal urut nama. */
export async function posSearch(q: string, warehouseId: number): Promise<PosItem[]> {
  const { searchLimit, itemRows } = await generalOf(prisma);
  const hits = q.trim()
    ? (await searchItems(q, { limit: searchLimit, sellableOnly: true })).map((h) => ({
        id: h.itemId,
        scanned: h.scannedUnitRowId,
        exact: h.rank === "barcode" || h.rank === "code",
      }))
    : (
        await prisma.item.findMany({
          where: { active: true, forSale: true },
          select: { id: true },
          orderBy: [{ name: "asc" }, { id: "asc" }],
          take: CATALOG,
        })
      ).map((i) => ({ id: i.id, scanned: null, exact: false }));
  const perUnit = (items: PosItem[]) =>
    rowsPerUnit(
      items,
      itemRows,
      (i) => !!hits.find((h) => h.id === i.itemId)?.scanned,
      (i, unitId) => ({ ...i, unitId }),
    );
  if (!q.trim() || hits.some((h) => h.exact)) return perUnit(await posItems(hits, warehouseId));
  // yang dipindai bisa nomor seri; nomor yang sama bisa dimiliki dua item, maka semuanya ditampilkan
  const serials = await prisma.itemSerial.findMany({
    where: { serialNo: q.trim().toUpperCase(), item: { active: true, forSale: true } },
    select: { itemId: true, serialNo: true, status: true, warehouseId: true },
    take: 5,
  });
  if (serials.length === 0) return perUnit(await posItems(hits, warehouseId));
  const found = await posItems(
    serials.map((s) => ({ id: s.itemId, scanned: null, exact: serials.length === 1 })),
    warehouseId,
  );
  return found.map((i) => {
    const s = serials.find((x) => x.itemId === i.itemId)!;
    const gone =
      s.status !== "IN_STOCK"
        ? `nomor seri ${s.serialNo} sudah ${SERIAL_STATUS[s.status].toLowerCase()}`
        : s.warehouseId !== warehouseId
          ? `nomor seri ${s.serialNo} ada di gudang lain`
          : null;
    return { ...i, serial: s.serialNo, blocked: i.blocked ?? gone };
  });
}

/** Data item untuk layar jual, urut sesuai hits. Item nonaktif tetap dikembalikan, dengan alasannya di `blocked`. */
export async function posItems(
  hits: { id: number; scanned: number | null; exact: boolean }[],
  warehouseId: number,
): Promise<PosItem[]> {
  const items = await prisma.item.findMany({
    where: { id: { in: hits.map((h) => h.id) } },
    include: {
      units: { include: { unit: true, prices: true }, orderBy: { conversion: "asc" } },
      brand: { select: { name: true } },
      image: { select: { updatedAt: true } },
      balances: { where: { warehouseId } },
    },
  });
  const general = await generalOf(prisma);
  const byId = new Map(items.map((i) => [i.id, i]));
  return hits.flatMap((h): PosItem[] => {
    const item = byId.get(h.id);
    if (!item || item.units.length === 0) return [];
    const units = item.units.map((u): PosUnit => {
      let price: string | null = null;
      try {
        price = pickUnitPrice(pricesOfUnit(item, u.id), item.priceMode, 1, "1").toFixed(2);
      } catch {
        // harga belum diatur: ditampilkan sebagai "-" dan ditolak saat dihitung
      }
      return { id: u.id, name: u.unit.name, conversion: u.conversion.toString(), price };
    });
    return [
      {
        itemId: item.id,
        code: item.code,
        name: item.name,
        imageVersion: item.image?.updatedAt.getTime() ?? null,
        units,
        unitId: h.scanned ?? (item.units.find((u) => u.conversion.eq(1)) ?? item.units[0]).id,
        stock: item.type === "GOODS" ? (item.balances[0]?.qty ?? new D(0)).toString() : null,
        exact: h.exact,
        blocked: !item.active ? "nonaktif" : !item.forSale ? "tidak untuk dijual" : null,
        useSerial: item.useSerial,
        serial: null,
        extra: itemExtra(item, general),
      },
    ];
  });
}

/** Sales di keranjang atau faktur. commission = teks isian, hanya untuk sales yang komisinya diketik. */
export type SalesRow = { id: number; name: string; manual: boolean; commission: string };
export const salesRow = (
  s: { id: number; name: string; commissionSystem: CommissionSystem },
  commission?: Prisma.Decimal,
): SalesRow => ({
  id: s.id,
  name: s.name,
  manual: s.commissionSystem === "NONE",
  commission: commission && !commission.isZero() ? String(Number(commission)).replace(".", ",") : "",
});

/** Pilihan pelanggan atau sales (20 teratas, hanya yang aktif). */
export async function partyOptions(
  kind: "pelanggan" | "sales",
  text: string,
): Promise<{ id: number; name: string; info: string; title?: string; manual?: boolean }[]> {
  const q = text.trim().slice(0, 100);
  const like = { contains: q, mode: "insensitive" as const };
  const byCode = kind === "pelanggan" && (await generalOf(prisma)).customerBy === "CODE";
  const query = {
    where: { active: true, ...(q ? { OR: [{ code: like }, { name: like }, { phone: like }] } : {}) },
    orderBy: [byCode ? { code: "asc" as const } : { name: "asc" as const }, { id: "asc" as const }],
    take: 20,
  };
  return kind === "sales"
    ? (await prisma.salesperson.findMany(query)).map((s) => ({
        id: s.id,
        name: s.name,
        info: `${s.code} · ${commissionText(s)}`,
        manual: s.commissionSystem === "NONE",
      }))
    : (await prisma.customer.findMany({ ...query, include: { group: true } })).map((c) => ({
        id: c.id,
        name: c.name,
        ...(byCode && { title: `${c.code} · ${c.name}` }),
        info: [c.code, c.phone, c.group?.name].filter(Boolean).join(" · "),
      }));
}

/** discount = teks diskon baris ("10+5" atau "Rp2.000/satuan"); nominal = true bila potongan Rp per satuan. */
export type QuoteLine = {
  price: string;
  discount: string;
  nominal: boolean;
  source: string | null;
  net: string;
  short: boolean;
};
export type Quote = {
  lines: QuoteLine[];
  subtotal: string;
  discount: string;
  discountText: string | null; // "10" = diskon nota 10%, termasuk potongan grup per faktur
  tax: string;
  taxMode: TaxMode;
  taxRate: string;
  rounding: string;
  total: string;
  warnings: string[];
};

/** Hitung keranjang untuk ditampilkan. Angka yang disimpan tetap dihitung ulang saat bayar. */
export async function quoteCart(
  cart: Cart,
  ctx: { timezone: string; canDiscount: boolean; warehouseId: number; taxMode: TaxMode; taxRate: string },
): Promise<Quote> {
  const priced = await priceCart(prisma, cart, {
    timezone: ctx.timezone,
    at: new Date(),
    canDiscount: ctx.canDiscount,
    taxMode: ctx.taxMode,
    taxRate: ctx.taxRate,
    round: true,
  });
  const { warnings, shortLines } = await stockWarnings(priced, ctx.warehouseId);
  return {
    lines: priced.lines.map((l, i) => ({
      price: l.unitPrice.toFixed(2),
      discount: discountLabel(l),
      nominal: l.discountPerUnit !== null,
      source: l.discountSource,
      net: l.net.toFixed(2),
      short: shortLines.has(i),
    })),
    subtotal: priced.subtotal.toFixed(2),
    discount: priced.discountAmount.toFixed(2),
    discountText: priced.discount,
    tax: priced.tax.toFixed(2),
    taxMode: priced.taxMode,
    taxRate: priced.taxRate.toString(),
    rounding: priced.rounding.toFixed(2),
    total: priced.total.toFixed(2),
    warnings,
  };
}

/**
 * Barang yang stoknya kurang di satu gudang, dengan isi rakitan diurai, dan harga di bawah harga pokok bila dinyalakan.
 * Hanya peringatan; yang menolak penjualan (setelan BLOCK) adalah issueGoods.
 */
export async function stockWarnings(
  priced: PricedCart,
  warehouseId: number,
): Promise<{ warnings: string[]; shortLines: Set<number> }> {
  const { stockCheck, warnBelowCost } = await generalOf(prisma);
  const cheap = warnBelowCost ? await belowCost(priced) : [];
  if (stockCheck === "NONE") return { warnings: cheap, shortLines: new Set() };
  const needs = (await stockNeeds(prisma, priced)).filter((n) => n.stocked);
  const need = new Map<number, Prisma.Decimal>();
  for (const n of needs) need.set(n.itemId, (need.get(n.itemId) ?? new D(0)).add(n.qty));
  const items = await prisma.item.findMany({
    where: { id: { in: [...need.keys()] } },
    select: { id: true, code: true, name: true, minStock: true, balances: { where: { warehouseId } } },
  });
  const short = items.filter((i) => need.get(i.id)!.gt(i.balances[0]?.qty ?? 0));
  const low =
    stockCheck === "MIN"
      ? items.filter(
          (i) =>
            !short.includes(i) &&
            i.minStock.gt(0) &&
            new D(i.balances[0]?.qty ?? 0).sub(need.get(i.id)!).lte(i.minStock),
        )
      : [];
  const shortIds = new Set(short.map((i) => i.id));
  const shortLines = new Set(needs.filter((n) => shortIds.has(n.itemId)).map((n) => n.line));
  return {
    shortLines,
    warnings: [
      ...short.map(
        (i) =>
          `Stok ${i.name} (${i.code}) tersisa ${(i.balances[0]?.qty ?? new D(0)).toString()}, dibutuhkan ${need.get(i.id)!.toString()}.`,
      ),
      ...low.map(
        (i) =>
          `Stok ${i.name} (${i.code}) tinggal ${new D(i.balances[0]?.qty ?? 0).sub(need.get(i.id)!).toString()} sesudah dijual, batas minimumnya ${i.minStock.toString()}.`,
      ),
      ...cheap,
    ],
  };
}

/** Baris yang nilainya setelah semua diskon, tanpa pajak, lebih kecil dari harga pokok master. Angka pokoknya tidak disebut. */
async function belowCost(priced: PricedCart): Promise<string[]> {
  const items = await prisma.item.findMany({
    where: { id: { in: priced.lines.map((l) => l.itemId) } },
    select: { id: true, costPrice: true },
  });
  const cost = new Map(items.map((i) => [i.id, i.costPrice]));
  const values = splitTotals(
    priced.lines.map((l) => l.net),
    priced,
    priced.taxMode,
  );
  return priced.lines.flatMap((l, i) =>
    values[i].goods.lt(cost.get(l.itemId)!.mul(l.baseQty))
      ? [`Harga jual ${l.name} (${l.code}) di bawah harga pokok.`]
      : [],
  );
}
