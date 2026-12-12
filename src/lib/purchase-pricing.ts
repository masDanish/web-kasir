// SATU-SATUNYA tempat hitungan faktur pembelian, pesanan, dan nilai persediaannya.
// Aturan sementara (belum terverifikasi di iPOS):
//  1. Diskon baris lalu diskon nota, keduanya bertingkat dan mengurangi HPP.
//  2. Pajak dihitung dari nilai setelah diskon nota dan tidak masuk HPP (dicatat sebagai pajak masukan).
//  3. Biaya lain tidak kena pajak dan menambah HPP, dibagi menurut nilai barang yang punya stok.
import { Prisma } from "../generated/prisma/client";
import { allocate, applyDiscount, computeTotals, parseDiscount, roundMoney, toBaseQty, type Num, type TaxMode, type Totals } from "./pricing";

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;

export class PurchaseError extends Error {}

export type PurchaseLineInput = {
  qty: Num; // satuan transaksi
  conversion: Num;
  price: Num; // per satuan transaksi
  discount?: string | null;
  stocked: boolean; // barang yang punya stok; jasa dan non-inventori = false
};
export type PurchaseInput = {
  lines: PurchaseLineInput[];
  discount?: string | null; // diskon nota
  otherCost?: Num;
  taxMode: TaxMode;
  taxRate: Num;
};
export type PurchaseLine = {
  gross: Dec;
  net: Dec; // setelah diskon baris = DocumentLine.total
  baseQty: Dec;
  goods: Dec; // nilai barang: setelah diskon nota, tanpa pajak, tanpa biaya lain
  tax: Dec; // bagian pajak faktur; jumlah goods + tax semua baris + biaya lain = total
  cost: Dec; // nilai perolehan: setelah diskon nota, tanpa pajak, termasuk biaya lain
  unitCost: Dec; // per satuan dasar, 6 desimal, untuk lapisan stok
  stockValue: Dec; // nilai yang dicatat mesin stok (baseQty x unitCost, 2 desimal)
  rounding: Dec; // cost - stockValue, dijurnal ke HPP agar faktur tetap seimbang
};
export type Purchase = Totals & { otherCost: Dec; lines: PurchaseLine[] };

/** Hitung satu faktur atau pesanan. Selalu berlaku: jumlah cost semua baris + pajak = total. */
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
    if (!baseQty.eq(baseQty.toDecimalPlaces(4))) throw new PurchaseError(`${where}: jumlah dalam satuan dasar lebih dari 4 angka desimal.`);
    const gross = roundMoney(price.mul(qty));
    return { gross, net: roundMoney(applyDiscount(gross, parseDiscount(l.discount))), baseQty, stocked: l.stocked };
  });

  const totals = computeTotals({ nets: rows.map((r) => r.net), discount: input.discount, otherCost, taxMode: input.taxMode, taxRate: input.taxRate });
  const discounts = allocate(totals.discountAmount, rows.map((r) => r.net));
  const bases = rows.map((r, i) => r.net.sub(discounts[i]));
  const taxes = allocate(totals.tax, bases);
  const goods = rows.map((_, i) => (input.taxMode === "INCLUDE" ? bases[i].sub(taxes[i]) : bases[i]));

  const extra = allocate(otherCost, costWeights(rows, goods));
  const lines = rows.map((r, i): PurchaseLine => {
    const cost = goods[i].add(extra[i]);
    const unitCost = cost.div(r.baseQty).toDecimalPlaces(6, D.ROUND_HALF_UP);
    const stockValue = r.stocked ? roundMoney(r.baseQty.mul(unitCost)) : zero;
    return { gross: r.gross, net: r.net, baseQty: r.baseQty, goods: goods[i], tax: taxes[i], cost, unitCost, stockValue, rounding: r.stocked ? cost.sub(stockValue) : zero };
  });
  return { ...totals, otherCost, lines };
}

/** Bobot biaya lain: nilai barang berstok; bila semuanya gratis memakai jumlahnya; tanpa barang berstok dibagi ke semua baris. */
function costWeights(rows: { stocked: boolean; baseQty: Dec }[], values: Dec[]): Dec[] {
  const zero = new D(0);
  const any = rows.some((r) => r.stocked);
  const pick = (of: (i: number) => Dec) => rows.map((r, i) => (!any || r.stocked ? of(i) : zero));
  const byValue = pick((i) => values[i]);
  return byValue.some((w) => w.gt(0)) ? byValue : pick((i) => rows[i].baseQty);
}
