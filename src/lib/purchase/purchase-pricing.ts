// SATU-SATUNYA tempat hitungan faktur pembelian, pesanan, dan nilai persediaannya.
// Aturan sementara (belum terverifikasi di iPOS):
//  1. Diskon baris lalu diskon nota, keduanya bertingkat dan mengurangi HPP.
//  2. Pajak dihitung dari nilai setelah diskon nota dan tidak masuk HPP (dicatat sebagai pajak masukan).
//  3. Biaya lain tidak kena pajak dan menambah HPP, dibagi menurut nilai barang yang punya stok,
//     kecuali dokumennya memilih akun biaya sendiri (expensed): biayanya lalu dicatat di akun itu saja.
//  4. Seperti iPOS, biaya lain bisa dibayar terpisah (separate): tidak masuk total, jadi tidak menjadi hutang ke supplier.
//  5. Potongan baris bisa persen bertingkat, atau Rp per satuan transaksi seperti di iPOS (tidak keduanya).
import { Prisma } from "../../generated/prisma/client";
import {
  allocate,
  applyDiscount,
  computeTotals,
  parseDiscount,
  roundMoney,
  splitTotals,
  toBaseQty,
  type Num,
  type TaxMode,
  type Totals,
} from "../catalog/pricing";

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;

export class PurchaseError extends Error {}

export type PurchaseLineInput = {
  qty: Num; // satuan transaksi
  conversion: Num;
  price: Num; // per satuan transaksi
  discount?: string | null;
  discountPerUnit?: Num | null; // potongan Rp per satuan transaksi; bila diisi, discount harus kosong
  stocked: boolean; // barang yang punya stok; jasa dan non-inventori = false
};
export type PurchaseInput = {
  lines: PurchaseLineInput[];
  discount?: string | null; // diskon nota
  otherCost?: Num;
  otherCostSeparate?: boolean; // dibayar terpisah dari kas, tidak masuk total
  otherCostExpensed?: boolean; // dicatat di akun biaya pilihan, tidak menambah HPP
  taxMode: TaxMode;
  taxRate: Num;
};
export type PurchaseLine = {
  gross: Dec;
  net: Dec; // setelah diskon baris = DocumentLine.total
  baseQty: Dec;
  goods: Dec; // nilai barang: setelah diskon nota, tanpa pajak, tanpa biaya lain
  tax: Dec; // bagian pajak faktur; jumlah goods + tax semua baris + biaya lain yang tidak terpisah = total
  cost: Dec; // nilai perolehan: setelah diskon nota, tanpa pajak, termasuk biaya lain kecuali expensed
  unitCost: Dec; // per satuan dasar, 6 desimal, untuk lapisan stok
  stockValue: Dec; // nilai yang dicatat mesin stok (baseQty x unitCost, 2 desimal)
  rounding: Dec; // cost - stockValue, dijurnal ke HPP agar faktur tetap seimbang
};
export type Purchase = Totals & {
  otherCost: Dec;
  otherCostSeparate: boolean;
  otherCostExpensed: boolean;
  lines: PurchaseLine[];
};

/**
 * Hitung satu faktur atau pesanan. Selalu berlaku: jumlah cost semua baris + pajak + biaya lain (bila expensed)
 * = total + biaya lain (bila separate). Jadi jurnalnya selalu seimbang.
 */
export function computePurchase(input: PurchaseInput): Purchase {
  if (input.lines.length === 0) throw new PurchaseError("Belum ada barang.");
  const zero = new D(0);
  const otherCost = new D(input.otherCost ?? 0);
  if (otherCost.isNegative()) throw new PurchaseError("Biaya lain tidak boleh negatif.");
  if (!otherCost.eq(roundMoney(otherCost))) throw new PurchaseError("Biaya lain maksimal 2 angka desimal.");

  const rows = input.lines.map((l, i) => {
    const where = `Baris ${i + 1}`;
    const qty = new D(l.qty);
    const price = new D(l.price);
    if (!qty.gt(0)) throw new PurchaseError(`${where}: jumlah harus lebih dari 0.`);
    if (price.isNegative()) throw new PurchaseError(`${where}: harga tidak boleh negatif.`);
    const baseQty = toBaseQty(qty, l.conversion);
    // stok disimpan 4 desimal: lebih halus dari itu jumlah lapisan dan nilainya tidak lagi cocok
    if (!baseQty.eq(baseQty.toDecimalPlaces(4)))
      throw new PurchaseError(`${where}: jumlah dalam satuan dasar lebih dari 4 angka desimal.`);
    const gross = roundMoney(price.mul(qty));
    const perUnit = l.discountPerUnit === null || l.discountPerUnit === undefined ? null : new D(l.discountPerUnit);
    if (perUnit === null)
      return { gross, net: roundMoney(applyDiscount(gross, parseDiscount(l.discount))), baseQty, stocked: l.stocked };
    if (l.discount) throw new PurchaseError(`${where}: pilih potongan persen atau Rp per satuan, tidak keduanya.`);
    if (perUnit.isNegative() || !perUnit.eq(roundMoney(perUnit)))
      throw new PurchaseError(`${where}: potongan Rp per satuan harus 0 atau lebih, maksimal 2 angka desimal.`);
    if (perUnit.gt(price)) throw new PurchaseError(`${where}: potongan Rp per satuan melebihi harganya.`);
    return { gross, net: roundMoney(price.sub(perUnit).mul(qty)), baseQty, stocked: l.stocked };
  });

  const separate = input.otherCostSeparate === true && otherCost.gt(0);
  const expensed = input.otherCostExpensed === true && otherCost.gt(0);
  const totals = computeTotals({
    nets: rows.map((r) => r.net),
    discount: input.discount,
    otherCost: separate ? zero : otherCost,
    taxMode: input.taxMode,
    taxRate: input.taxRate,
  });
  const parts = splitTotals(
    rows.map((r) => r.net),
    totals,
    input.taxMode,
  );
  const goods = parts.map((p) => p.goods);

  const extra = allocate(expensed ? zero : otherCost, costWeights(rows, goods));
  const lines = rows.map((r, i): PurchaseLine => {
    const cost = goods[i].add(extra[i]);
    const unitCost = cost.div(r.baseQty).toDecimalPlaces(6, D.ROUND_HALF_UP);
    const stockValue = r.stocked ? roundMoney(r.baseQty.mul(unitCost)) : zero;
    return {
      gross: r.gross,
      net: r.net,
      baseQty: r.baseQty,
      goods: goods[i],
      tax: parts[i].tax,
      cost,
      unitCost,
      stockValue,
      rounding: r.stocked ? cost.sub(stockValue) : zero,
    };
  });
  return { ...totals, otherCost, otherCostSeparate: separate, otherCostExpensed: expensed, lines };
}

/** Bobot biaya lain: nilai barang berstok; bila semuanya gratis memakai jumlahnya; tanpa barang berstok dibagi ke semua baris. */
function costWeights(rows: { stocked: boolean; baseQty: Dec }[], values: Dec[]): Dec[] {
  const zero = new D(0);
  const any = rows.some((r) => r.stocked);
  const pick = (of: (i: number) => Dec) => rows.map((r, i) => (!any || r.stocked ? of(i) : zero));
  const byValue = pick((i) => values[i]);
  return byValue.some((w) => w.gt(0)) ? byValue : pick((i) => rows[i].baseQty);
}
