import { PosError } from "@/lib/pos-pricing";
import { prisma } from "@/lib/prisma";
import { documentDate, PurchaseError } from "@/lib/purchase";
import { parseSalesPricing, priceSale } from "@/lib/sales-pricing";
import { denied, reply } from "../../pembelian/context";
import { salesContext } from "../context";

// Pratinjau harga, diskon, dan total. Hanya membaca, jadi hak harga manual tidak diperiksa di sini;
// saat disimpan dan diposting semuanya dihitung lagi beserta haknya.
export async function POST(req: Request) {
  const ctx = await salesContext();
  if (!ctx) return denied();
  try {
    const raw = (await req.json().catch(() => null)) as { date?: unknown } | null;
    const at = documentDate(typeof raw?.date === "string" ? raw.date : "", ctx.branch.timezone);
    const r = await priceSale(prisma, parseSalesPricing(raw), { timezone: ctx.branch.timezone, at, canPrice: true });
    return reply({
      lines: r.lines.map((l) => ({ price: l.unitPrice.toFixed(2), discount: l.discountTiers.join("+"), source: l.discountSource, net: l.net.toFixed(2) })),
      subtotal: r.subtotal.toFixed(2), discount: r.discountAmount.toFixed(2), tax: r.tax.toFixed(2), otherCost: r.otherCost.toFixed(2), total: r.total.toFixed(2),
    });
  } catch (e) {
    if (e instanceof PosError || e instanceof PurchaseError) return Response.json({ message: e.message }, { status: 422 });
    throw e;
  }
}
