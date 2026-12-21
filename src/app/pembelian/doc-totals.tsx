import type { Prisma } from "@/generated/prisma/client";
import { rp } from "@/lib/core/format";

type Dec = Prisma.Decimal;
type Doc = {
  subtotal: Dec;
  discount: string | null;
  taxMode: string;
  taxRate: Dec;
  tax: Dec;
  otherCost: Dec;
  rounding: Dec;
  total: Dec;
  otherCostSeparate?: boolean; // faktur beli: biaya lain dibayar terpisah, tidak masuk total
};

/** Kaki tabel barang pada rincian pesanan dan faktur. span = jumlah kolom sebelum kolom nilai. */
export function DocTotals({ doc: d, span }: { doc: Doc; span: number }) {
  const beforeTax = d.taxMode === "EXCLUDE" ? d.total.sub(d.tax) : d.total;
  const inTotal = d.otherCostSeparate ? d.otherCost.mul(0) : d.otherCost;
  const row = (label: React.ReactNode, value: React.ReactNode) => (
    <tr>
      <td colSpan={span} style={{ textAlign: "right", padding: "8px 16px" }}>
        {label}
      </td>
      <td className="num">{value}</td>
    </tr>
  );
  return (
    <tfoot>
      {row("Subtotal", rp(d.subtotal))}
      {d.discount &&
        row(`Diskon nota ${d.discount}%`, `-${rp(d.subtotal.sub(beforeTax.sub(inTotal).sub(d.rounding)))}`)}
      {d.taxMode !== "NONE" &&
        row(`${d.taxMode === "INCLUDE" ? "Termasuk pajak" : "Pajak"} ${d.taxRate.toString()}%`, rp(d.tax))}
      {!inTotal.isZero() && row("Biaya lain", rp(d.otherCost))}
      {!d.rounding.isZero() && row("Pembulatan", rp(d.rounding))}
      {row(<b>Total</b>, <b>{rp(d.total)}</b>)}
      {d.otherCostSeparate && !d.otherCost.isZero() && row("Biaya lain dibayar terpisah", rp(d.otherCost))}
    </tfoot>
  );
}
