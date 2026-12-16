// SATU-SATUNYA tempat aturan harga dan diskon. Semua transaksi wajib memanggil computeLine.
// Aturan sementara (belum terverifikasi di iPOS), semuanya ada di berkas ini:
//  1. Harga: tingkat jumlah = minQty terbesar yang <= jumlah beli; level tidak ada -> level 1.
//  2. Diskon: HANYA satu sumber dipakai, urutan: manual (diketik kasir) > promo > diskon grup per item > diskon grup > diskon item.
//  3. Diskon bertingkat dihitung berurutan; pembulatan 2 desimal (half up) hanya di akhir baris.
//  4. Diskon nominal (promo Rp per satuan yang dijual): potongan = nominal x jumlah, harga baris tidak di bawah 0.
import { Prisma } from "../../generated/prisma/client";
import { rp } from "../core/format";
import { checkDiscount } from "./discount";

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;
// uang dan jumlah tidak boleh float: hanya Decimal atau string
export type Num = Dec | string;

export type PriceMode = "SINGLE" | "BY_QUANTITY" | "BY_LEVEL" | "BY_UNIT";
export type PriceRow = { level: number; minQty: Num; price: Num };
export type DiscountSource = "MANUAL" | "PROMO" | "GROUP_ITEM" | "GROUP" | "ITEM";
/** discount = persen bertingkat; amount = potongan Rp per satuan yang dijual. Yang terisi lebih dulu dipakai, persen lebih dulu. */
export type DiscountInput = {
  source: DiscountSource;
  discount: string | null | undefined;
  amount?: Num | null;
};

export const SOURCE_ORDER: DiscountSource[] = ["MANUAL", "PROMO", "GROUP_ITEM", "GROUP", "ITEM"];

export const roundMoney = (v: Dec) => v.toDecimalPlaces(2, D.ROUND_HALF_UP);

/** "10+5+2" -> ["10","5","2"]; lempar error bila format salah. */
export function parseDiscount(value: string | null | undefined): string[] {
  const text = (value ?? "").replace(/\s+/g, "");
  if (!text) return [];
  const bad = checkDiscount(text);
  if (bad) throw new Error(bad);
  return text.split("+");
}

/** Terapkan diskon berurutan (bukan dijumlahkan), tanpa pembulatan. */
export function applyDiscount(base: Num, tiers: string[]): Dec {
  let v = new D(base);
  for (const t of tiers) v = v.mul(new D(100).minus(new D(t)).div(100));
  return v;
}

/** Jumlah dalam satuan dasar = jumlah transaksi x konversi satuan. */
export function toBaseQty(qty: Num, conversion: Num): Dec {
  return new D(qty).mul(new D(conversion));
}

/** Mode SINGLE: harga satuan lain = harga satuan dasar x konversi, dibulatkan 2 desimal. */
export function scalePrices(rows: PriceRow[], conversion: Num): PriceRow[] {
  return rows.map((r) => ({ ...r, price: roundMoney(new D(r.price).mul(new D(conversion))) }));
}

/** Pilih harga satuan sesuai mode harga item, level pelanggan, dan jumlah beli. */
export function pickUnitPrice(rows: PriceRow[], mode: PriceMode, level: number, qty: Num): Dec {
  if (rows.length === 0) throw new Error("Harga jual belum diatur.");
  const byLevel = mode === "BY_LEVEL";
  const byQty = mode === "BY_QUANTITY";

  // level yang dipakai: hanya mode BY_LEVEL yang membedakan level; level kosong -> level 1
  const wanted = byLevel ? level : 1;
  let pool = rows.filter((r) => r.level === wanted);
  if (pool.length === 0) pool = rows.filter((r) => r.level === 1);
  if (pool.length === 0) throw new Error("Harga jual belum diatur untuk level ini.");

  const sorted = [...pool].sort((a, b) => new D(a.minQty).cmp(new D(b.minQty)));
  if (!byQty) return new D(sorted[0].price);

  const q = new D(qty);
  let chosen = sorted[0]; // jumlah di bawah tingkat terkecil memakai tingkat terkecil
  for (const r of sorted) if (new D(r.minQty).lte(q)) chosen = r;
  return new D(chosen.price);
}

export type GroupItemDiscountRow = { groupId: number; minQty: Num; discount: string };

/** Diskon grup per item: tingkat dengan minQty terbesar yang tidak melebihi jumlah beli; tidak ada -> null. */
export function pickGroupItemDiscount(rows: GroupItemDiscountRow[], groupId: number | null, qty: Num): string | null {
  if (groupId === null) return null;
  const q = new D(qty);
  let best: GroupItemDiscountRow | null = null;
  for (const r of rows) {
    if (r.groupId !== groupId) continue;
    const m = new D(r.minQty);
    if (m.gt(q)) continue;
    if (!best || m.gt(new D(best.minQty))) best = r;
  }
  return best ? best.discount : null;
}

/** Potongan nominal per satuan: null bila kosong; lempar error bila bukan angka 0 atau lebih. */
export function parseAmount(value: Num | null | undefined): Dec | null {
  if (value === null || value === undefined || value === "") return null;
  const v = new D(value);
  if (!v.isFinite() || v.isNegative()) throw new Error("Potongan nominal harus 0 atau lebih.");
  if (v.decimalPlaces() > 2) throw new Error("Potongan nominal maksimal 2 angka desimal.");
  return v;
}

/** Pilih satu sumber diskon (tidak ditumpuk) menurut SOURCE_ORDER: persen bertingkat atau nominal per satuan. */
export function pickDiscount(inputs: DiscountInput[]): {
  source: DiscountSource | null;
  tiers: string[];
  perUnit: Dec | null;
} {
  for (const source of SOURCE_ORDER) {
    const found = inputs.find((i) => i.source === source);
    const tiers = parseDiscount(found?.discount);
    if (tiers.length > 0) return { source, tiers, perUnit: null };
    const perUnit = parseAmount(found?.amount);
    if (perUnit !== null) return { source, tiers: [], perUnit };
  }
  return { source: null, tiers: [], perUnit: null };
}

export type LineInput = {
  qty: Num;
  conversion: Num; // konversi satuan transaksi ke satuan dasar
  priceMode: PriceMode;
  prices: PriceRow[]; // harga milik satuan yang dijual
  level: number; // level harga grup pelanggan (default 1)
  discounts: DiscountInput[];
};

export type LineResult = {
  unitPrice: Dec;
  gross: Dec;
  discountSource: DiscountSource | null;
  discountTiers: string[];
  discountPerUnit: Dec | null; // potongan nominal per satuan yang dijual; null bila diskon persen atau tanpa diskon
  discountAmount: Dec;
  net: Dec;
  baseQty: Dec;
};

export function computeLine(input: LineInput): LineResult {
  const qty = new D(input.qty);
  if (qty.lte(0)) throw new Error("Jumlah harus lebih dari 0.");
  const unitPrice = pickUnitPrice(input.prices, input.priceMode, input.level, qty);
  const gross = roundMoney(unitPrice.mul(qty));
  const { source, tiers, perUnit } = pickDiscount(input.discounts);
  const net =
    perUnit === null ? roundMoney(applyDiscount(gross, tiers)) : D.max(gross.minus(roundMoney(perUnit.mul(qty))), 0);
  return {
    unitPrice,
    gross,
    discountSource: source,
    discountTiers: tiers,
    discountPerUnit: perUnit,
    discountAmount: gross.minus(net),
    net,
    baseQty: toBaseQty(qty, input.conversion),
  };
}

/** Teks diskon baris untuk layar: "10+5" (persen) atau "Rp2.000/satuan" (nominal). */
export const discountLabel = (l: { discountTiers: string[]; discountPerUnit: Dec | null }) =>
  l.discountPerUnit === null ? l.discountTiers.join("+") : `Rp${rp(l.discountPerUnit)}/satuan`;

export type TaxMode = "NONE" | "EXCLUDE" | "INCLUDE";
export type TotalsInput = {
  nets: Num[]; // net tiap baris
  discount?: string | null; // diskon nota bertingkat, setelah diskon baris
  otherCost?: Num;
  taxMode: TaxMode;
  taxRate: Num; // persen
  roundTo?: number; // total dibulatkan ke atas ke kelipatan ini; 0 = tidak
};
export type Totals = { subtotal: Dec; discountAmount: Dec; tax: Dec; rounding: Dec; total: Dec };

/** Tambahan supaya total menjadi kelipatan roundTo. Dibulatkan ke atas, seperti di iPOS 4.0.9.0. */
export const roundingOf = (total: Dec, roundTo = 0): Dec =>
  roundTo > 0 ? total.div(roundTo).toDecimalPlaces(0, D.ROUND_CEIL).mul(roundTo).sub(total) : new D(0);

/**
 * Total nota. Pajak dihitung dari nilai setelah diskon nota (biaya lain tidak kena pajak).
 * EXCLUDE: pajak ditambahkan. INCLUDE: total tetap, pajak hanya dipisahkan dari dalamnya.
 * Pembulatan total hanya bila roundTo diisi (Pengaturan Umum), dan tercatat terpisah di rounding.
 */
export function computeTotals(input: TotalsInput): Totals {
  const subtotal = input.nets.reduce<Dec>((s, n) => s.add(new D(n)), new D(0));
  const base = roundMoney(applyDiscount(subtotal, parseDiscount(input.discount)));
  const rate = new D(input.taxRate);
  if (rate.isNegative() || rate.gt(100)) throw new Error("Tarif pajak harus 0 sampai 100.");
  let tax = new D(0);
  if (input.taxMode === "EXCLUDE") tax = roundMoney(base.mul(rate).div(100));
  if (input.taxMode === "INCLUDE") tax = roundMoney(base.mul(rate).div(rate.add(100)));
  const withTax = input.taxMode === "EXCLUDE" ? base.add(tax) : base;
  const total = withTax.add(new D(input.otherCost ?? 0));
  const rounding = roundingOf(total, input.roundTo);
  return { subtotal, discountAmount: subtotal.sub(base), tax, rounding, total: total.add(rounding) };
}

/** Uraikan total nota ke tiap baris: goods = nilai setelah diskon nota tanpa pajak, tax = bagian pajaknya. Tepat sampai sen. */
export function splitTotals(nets: Dec[], totals: Totals, taxMode: TaxMode): { goods: Dec; tax: Dec }[] {
  const discounts = allocate(totals.discountAmount, nets);
  const bases = nets.map((n, i) => n.sub(discounts[i]));
  const taxes = allocate(totals.tax, bases);
  return bases.map((b, i) => ({ goods: taxMode === "INCLUDE" ? b.sub(taxes[i]) : b, tax: taxes[i] }));
}

/** DocumentLine.netTotal tiap baris. Jumlahnya selalu = total - pajak - biaya lain - pembulatan. */
export const netTotals = (priced: Totals & { taxMode: TaxMode; lines: { net: Dec }[] }): Dec[] =>
  splitTotals(
    priced.lines.map((l) => l.net),
    priced,
    priced.taxMode,
  ).map((x) => x.goods);

/**
 * Bagi nilai (2 desimal, >= 0) menurut bobot. Jumlah hasilnya selalu tepat sama dengan nilai,
 * dan tiap bagian meleset kurang dari satu sen: sen sisa dibagikan ke pecahan terbesar lebih dulu.
 * Semua bobot nol: semua bagian nol, pemanggil yang menentukan bobot pengganti.
 */
export function allocate(amount: Dec, weights: Dec[]): Dec[] {
  const sum = weights.reduce((s, w) => s.add(w), new D(0));
  if (amount.isZero() || sum.isZero()) return weights.map(() => new D(0));
  const exact = weights.map((w) => amount.mul(w).div(sum));
  const out = exact.map((v) => v.toDecimalPlaces(2, D.ROUND_DOWN));
  let cents = amount
    .sub(out.reduce((s, v) => s.add(v), new D(0)))
    .mul(100)
    .toNumber(); // bilangan bulat kecil: jumlah sen sisa
  const order = exact.map((v, i) => ({ i, rest: v.sub(out[i]) })).sort((a, b) => b.rest.cmp(a.rest) || a.i - b.i);
  for (const o of order) {
    if (cents <= 0) break;
    out[o.i] = out[o.i].add("0.01");
    cents--;
  }
  return out;
}
