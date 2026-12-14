// Komisi sales = persen + nominal sales x jumlah + komisi per satuan item x jumlah (keputusan pemilik 2026-12-15).
// Ketiganya dibagi rata ke semua sales pada nota. Persen dihitung dari nilai sebelum pajak dan biaya lain; jumlah
// mengikuti satuan yang dijual di baris itu. Cara membaginya belum terverifikasi di iPOS. Tidak dijurnal.
import { Prisma } from "../../generated/prisma/client";
import { roundMoney } from "../catalog/pricing";

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;
/** goods = nilai bersih baris setelah semua diskon. Baris yang gratis tidak mendapat komisi per barang. */
export type CommissionLine = { qty: Dec; goods: Dec; salesCommission: Dec };

/** Nilai yang dikenai komisi. Pajak dikurangkan baik saat ditambahkan maupun saat sudah termasuk harga. */
export const commissionBase = (t: { total: Dec; tax: Dec; otherCost?: Dec }): Dec =>
  t.total.sub(t.tax).sub(t.otherCost ?? 0);

/** Bagian satu sales dari komisi yang dikali jumlah, belum dibulatkan. amount = komisi nominal sales itu. */
const perItem = (lines: CommissionLine[], amount: Dec, people: number): Dec =>
  lines
    .filter((l) => l.goods.gt(0))
    .reduce((s, l) => s.add(amount.add(l.salesCommission).mul(l.qty)), new D(0))
    .div(people);

/** Komisi tiap sales, searah dengan `people`. */
export const saleCommissions = (
  base: Dec,
  lines: CommissionLine[],
  people: { commissionRate: Dec; commissionAmount: Dec }[],
): Dec[] =>
  people.map((p) =>
    roundMoney(
      base
        .mul(p.commissionRate)
        .div(100)
        .div(people.length)
        .add(perItem(lines, p.commissionAmount, people.length)),
    ),
  );

/**
 * Komisi yang seharusnya sudah dikurangi sampai retur ini (kumulatif). Bagian persen sebanding nilai barang yang
 * kembali, bagian per barang menurut jumlahnya. returnedQty dan returnedGoods = seluruh yang sudah kembali.
 */
export function returnedCommission(
  sale: { commission: Dec; commissionAmount: Dec; people: number },
  lines: (CommissionLine & { returnedQty: Dec })[],
  returnedGoods: Dec,
): Dec {
  const goods = lines.reduce((s, l) => s.add(l.goods), new D(0));
  if (goods.isZero()) return new D(0);
  const percent = sale.commission.sub(perItem(lines, sale.commissionAmount, sale.people));
  const back = lines.map((l) => ({ ...l, qty: l.returnedQty }));
  return roundMoney(
    percent
      .mul(returnedGoods)
      .div(goods)
      .add(perItem(back, sale.commissionAmount, sale.people)),
  );
}
