import { apiContext } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";
import { PurchaseError } from "@/lib/purchase/purchase";
import { loadReturnable, parseReturnLines, quoteReturn } from "@/lib/purchase/purchase-return";
import { denied, reply } from "../context";

// Pratinjau nilai retur. Hanya membaca; saat disimpan semuanya dihitung lagi.
export async function POST(req: Request) {
  const ctx = await apiContext("returbeli.create");
  if (!ctx) return denied();
  try {
    const { invoiceId, lines } = parseReturnLines(await req.json().catch(() => null));
    const q = quoteReturn(await loadReturnable(prisma, ctx.branch.id, invoiceId), lines);
    return reply({
      lines: q.lines.map((l) => ({ id: l.source.id, goods: l.goods.toFixed(2) })),
      subtotal: q.subtotal.toFixed(2),
      tax: q.tax.toFixed(2),
      total: q.total.toFixed(2),
      offset: q.offset.toFixed(2),
      refund: q.refund.toFixed(2),
    });
  } catch (e) {
    if (e instanceof PurchaseError) return Response.json({ message: e.message }, { status: 422 });
    throw e;
  }
}
