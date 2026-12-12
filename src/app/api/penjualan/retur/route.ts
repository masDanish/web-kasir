import { apiContext } from "@/lib/auth";
import { PosError } from "@/lib/pos-pricing";
import { prisma } from "@/lib/prisma";
import { PurchaseError } from "@/lib/purchase";
import { parseReturnLines } from "@/lib/purchase-return";
import { loadSold, quoteSalesReturn } from "@/lib/sales-return";
import { denied, reply } from "../../pembelian/context";

// Pratinjau nilai retur jual. Hanya membaca; saat disimpan semuanya dihitung lagi.
export async function POST(req: Request) {
  const ctx = await apiContext("returjual.create");
  if (!ctx) return denied();
  try {
    const { invoiceId, lines } = parseReturnLines(await req.json().catch(() => null));
    const q = quoteSalesReturn(await loadSold(prisma, ctx.branch.id, invoiceId), lines);
    return reply({
      lines: q.lines.map((l) => ({ id: l.source.id, goods: l.goods.toFixed(2) })),
      subtotal: q.subtotal.toFixed(2), tax: q.tax.toFixed(2), total: q.total.toFixed(2), offset: q.offset.toFixed(2), refund: q.refund.toFixed(2),
    });
  } catch (e) {
    // isian retur dibaca dengan fungsi yang sama dengan pembelian, jadi PurchaseError juga wajar di sini
    if (e instanceof PosError || e instanceof PurchaseError) return Response.json({ message: e.message }, { status: 422 });
    throw e;
  }
}
