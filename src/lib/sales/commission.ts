// Komisi sales = komisi persen + komisi nominal per barang (keputusan pemilik 2026-12-15). Keduanya dibagi rata ke
// semua sales pada nota: persen dari nilai sebelum pajak dan biaya lain, nominal sekali untuk tiap barang berbeda
// (berapa pun jumlah dan satuannya). Cara membaginya belum terverifikasi di iPOS. Tidak dijurnal.
import { Prisma } from "../../generated/prisma/client";
import { roundMoney } from "../catalog/pricing";

type Dec = Prisma.Decimal;
export type CommissionTerms = { commissionRate: Dec; commissionAmount: Dec };

/** Nilai yang dikenai komisi. Pajak dikurangkan baik saat ditambahkan maupun saat sudah termasuk harga. */
export const commissionBase = (t: { total: Dec; tax: Dec; otherCost?: Dec }): Dec =>
  t.total.sub(t.tax).sub(t.otherCost ?? 0);

/** Komisi tiap sales, searah dengan `people`. `items` = banyaknya barang berbeda yang mendapat komisi nominal. */
export function splitCommission(base: Dec, items: number, people: CommissionTerms[]): Dec[] {
  return people.map((p) =>
    roundMoney(base.mul(p.commissionRate).div(100).add(p.commissionAmount.mul(items)).div(people.length)),
  );
}

/** Komisi satu nota. Barang yang seluruhnya gratis tidak mendapat komisi nominal. */
export function saleCommissions(
  sale: { total: Dec; tax: Dec; otherCost?: Dec; lines: { itemId: number; net: Dec }[] },
  people: CommissionTerms[],
): Dec[] {
  const base = commissionBase(sale);
  const items = base.gt(0) ? new Set(sale.lines.filter((l) => l.net.gt(0)).map((l) => l.itemId)).size : 0;
  return splitCommission(base, items, people);
}
