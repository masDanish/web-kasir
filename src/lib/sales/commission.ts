// Komisi sales mengikuti iPOS 4.0.9.0 (dicoba 2026-12-16): tiap sales memakai satu sistem, dan komisinya tidak dibagi
// dengan sales lain di nota yang sama. Jurnalnya di commission-journal.ts.
// - Perbarang harga jual: persen dari nilai baris setelah diskon baris (sebelum diskon nota), atau Rp per barang.
// - Total faktur: persen dari total akhir yang dibayar pelanggan (termasuk pajak dan biaya lain), atau Rp per faktur.
// - Per item: komisi sales di satuan item dikali jumlah.
// - Tidak aktif: nilainya diketik di transaksi.
import { Prisma, type CommissionSystem } from "../../generated/prisma/client";
import { roundMoney } from "../catalog/pricing";

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;
const zero = new D(0);
const sum = (list: Dec[]) => list.reduce((s, v) => s.add(v), zero);

export const COMMISSION_SYSTEMS = {
  NONE: "Tidak aktif",
  SALE_PRICE: "Perbarang harga jual",
  INVOICE_TOTAL: "Total faktur",
  ITEM: "Per item",
} as const satisfies Record<CommissionSystem, string>;

export type CommissionTerms = {
  commissionSystem: CommissionSystem;
  /** nilainya commissionAmount (Rp), bukan commissionRate (%) */
  commissionByAmount: boolean;
  commissionRate: Dec;
  commissionAmount: Dec;
};
export const TERMS_SELECT = {
  commissionSystem: true,
  commissionByAmount: true,
  commissionRate: true,
  commissionAmount: true,
} as const;
export const termsOf = (s: CommissionTerms): CommissionTerms => ({
  commissionSystem: s.commissionSystem,
  commissionByAmount: s.commissionByAmount,
  commissionRate: s.commissionRate,
  commissionAmount: s.commissionAmount,
});

/** Contoh: "Total faktur 2%" atau "Perbarang harga jual Rp500". */
export function commissionText(s: CommissionTerms): string {
  const label = COMMISSION_SYSTEMS[s.commissionSystem];
  if (s.commissionSystem === "NONE" || s.commissionSystem === "ITEM") return label;
  const value = (v: Dec) => Number(v).toLocaleString("id-ID", { maximumFractionDigits: 2 });
  return s.commissionByAmount ? `${label} Rp${value(s.commissionAmount)}` : `${label} ${value(s.commissionRate)}%`;
}

/** net = nilai baris setelah diskon baris, sebelum diskon nota. Baris yang gratis tidak mendapat komisi per barang. */
export type CommissionLine = { qty: Dec; net: Dec; salesCommission: Dec };
/** goods = nilai bersih baris setelah semua diskon. Hanya untuk nota lama. */
type SoldCommissionLine = CommissionLine & { goods: Dec; returnedQty: Dec };

/** Nilai barang tanpa pajak dan biaya lain, dasar hitungan poin. */
export const goodsValue = (t: { total: Dec; tax: Dec; otherCost?: Dec; rounding?: Dec }): Dec =>
  t.total
    .sub(t.tax)
    .sub(t.otherCost ?? 0)
    .sub(t.rounding ?? 0);

const paidLines = <T extends CommissionLine>(lines: T[]) => lines.filter((l) => l.net.gt(0));

/** Komisi satu sales. manual = nilai yang diketik, hanya dipakai bila sistemnya tidak aktif. */
export function commissionOf(s: CommissionTerms, sale: { total: Dec; lines: CommissionLine[] }, manual: Dec): Dec {
  const percent = (v: Dec) => v.mul(s.commissionRate).div(100);
  switch (s.commissionSystem) {
    case "NONE":
      return manual;
    case "ITEM":
      return roundMoney(sum(paidLines(sale.lines).map((l) => l.salesCommission.mul(l.qty))));
    case "SALE_PRICE":
      return roundMoney(
        s.commissionByAmount
          ? sum(paidLines(sale.lines).map((l) => s.commissionAmount.mul(l.qty)))
          : percent(sum(sale.lines.map((l) => l.net))),
      );
    case "INVOICE_TOTAL":
      return roundMoney(s.commissionByAmount ? s.commissionAmount : percent(sale.total));
  }
}

type SoldCommission = Omit<CommissionTerms, "commissionSystem"> & {
  commission: Dec;
  /** null = nota dari sebelum 2026-12-16 */
  commissionSystem: CommissionSystem | null;
  people: number;
};

/**
 * Komisi yang seharusnya sudah dikurangi sampai retur ini (kumulatif), tidak pernah melebihi komisi penjualannya.
 * Seperti di iPOS, rumus penjualannya dipakai atas nilai yang kembali: total faktur nominal langsung hilang seluruhnya
 * pada retur pertama. Komisi yang diketik berkurang sebanding nilai barang yang kembali.
 * returned = seluruh yang sudah kembali: goods tanpa pajak, total dengan pajak.
 */
export function returnedCommission(
  sale: SoldCommission,
  lines: SoldCommissionLine[],
  returned: { goods: Dec; total: Dec },
): Dec {
  const goods = sum(lines.map((l) => l.goods));
  const share = (v: Dec) => (goods.isZero() ? zero : v.mul(returned.goods).div(goods));
  if (sale.commissionSystem === null) return oldReturnedCommission(sale, lines, returned.goods);
  if (sale.commissionSystem === "NONE") return roundMoney(share(sale.commission));
  if (returned.goods.isZero() && lines.every((l) => l.returnedQty.isZero())) return zero;
  const back = commissionOf(
    { ...sale, commissionSystem: sale.commissionSystem },
    {
      total: returned.total,
      lines: paidLines(lines).map((l) => ({
        qty: l.returnedQty,
        net: l.net.mul(l.returnedQty).div(l.qty),
        salesCommission: l.salesCommission,
      })),
    },
    zero,
  );
  return D.min(back, sale.commission);
}

/** Nota lama: persen + nominal sales + komisi item, semuanya dibagi rata antar sales. */
function oldReturnedCommission(sale: SoldCommission, lines: SoldCommissionLine[], returnedGoods: Dec): Dec {
  const goods = sum(lines.map((l) => l.goods));
  if (goods.isZero()) return zero;
  const perItem = (qty: (l: SoldCommissionLine) => Dec) =>
    sum(lines.filter((l) => l.goods.gt(0)).map((l) => sale.commissionAmount.add(l.salesCommission).mul(qty(l)))).div(
      sale.people,
    );
  const percent = sale.commission.sub(perItem((l) => l.qty));
  return roundMoney(
    percent
      .mul(returnedGoods)
      .div(goods)
      .add(perItem((l) => l.returnedQty)),
  );
}
