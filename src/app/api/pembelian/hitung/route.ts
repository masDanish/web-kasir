import { prisma } from "@/lib/core/prisma";
import { parsePricing, priceLines, PurchaseError } from "@/lib/purchase/purchase";
import { denied, purchaseContext, reply } from "../context";

// Pratinjau total. Hanya membaca; saat disimpan dan diposting semuanya dihitung lagi.
export async function POST(req: Request) {
  if (!(await purchaseContext())) return denied();
  try {
    const r = await priceLines(prisma, parsePricing(await req.json().catch(() => null)));
    return reply({
      lines: r.lines.map((l) => ({ net: l.net.toFixed(2) })),
      subtotal: r.subtotal.toFixed(2),
      discount: r.discountAmount.toFixed(2),
      tax: r.tax.toFixed(2),
      otherCost: r.otherCost.toFixed(2),
      total: r.total.toFixed(2),
      separate: r.otherCostSeparate,
    });
  } catch (e) {
    if (e instanceof PurchaseError) return Response.json({ message: e.message }, { status: 422 });
    throw e;
  }
}
