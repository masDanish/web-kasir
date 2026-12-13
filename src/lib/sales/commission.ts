// Komisi sales. Aturan sementara (belum terverifikasi di iPOS): nilai sebelum pajak dan biaya lain dibagi rata
// ke semua sales pada nota, lalu dikali persen komisi masing-masing. Tidak dijurnal.
import { Prisma } from "../../generated/prisma/client";
import { roundMoney } from "../catalog/pricing";

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;

/** Nilai yang dikenai komisi. Pajak dikurangkan baik saat ditambahkan maupun saat sudah termasuk harga. */
export const commissionBase = (t: { total: Dec; tax: Dec; otherCost?: Dec }): Dec =>
  t.total.sub(t.tax).sub(t.otherCost ?? 0);

/** Komisi tiap sales, searah dengan `rates` (persen). */
export function splitCommission(base: Dec, rates: Dec[]): Dec[] {
  if (rates.length === 0) return [];
  const share = new D(base).div(rates.length);
  return rates.map((r) => roundMoney(share.mul(r).div(100)));
}
