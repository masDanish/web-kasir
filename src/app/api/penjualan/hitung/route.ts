import { discountLabel } from "@/lib/catalog/pricing";
import { stockWarnings } from "@/lib/pos/pos-catalog";
import { PosError } from "@/lib/pos/pos-pricing";
import { prisma } from "@/lib/core/prisma";
import { documentDate, PurchaseError } from "@/lib/purchase/purchase";
import { parseSalesPricing, priceSale } from "@/lib/sales/sales-pricing";
import { denied, reply } from "../../pembelian/context";
import { salesContext } from "../context";

// Pratinjau harga, diskon, dan total. Hanya membaca, jadi hak harga manual tidak diperiksa di sini;
// saat disimpan dan diposting semuanya dihitung lagi beserta haknya.
export async function POST(req: Request) {
  const ctx = await salesContext();
  if (!ctx) return denied();
  try {
    const raw = (await req.json().catch(() => null)) as {
      date?: unknown;
      orderId?: unknown;
      gudang?: unknown;
      faktur?: unknown;
    } | null;
    const at = documentDate(typeof raw?.date === "string" ? raw.date : "", ctx.branch.timezone);
    const int = (v: unknown) =>
      typeof v === "number" && Number.isSafeInteger(v) && v > 0 && v <= 2147483647 ? v : null;
    // faktur dari pesanan: harga mengikuti baris pesanannya. Pesanan dan gudang cabang lain dianggap tidak ada.
    const orderId = int(raw?.orderId);
    const order =
      orderId === null
        ? null
        : await prisma.document.findFirst({
            where: { id: orderId, branchId: ctx.branch.id, type: "SALES_ORDER" },
            select: {
              lines: { select: { id: true, itemUnitId: true, price: true, discount: true, discountPerUnit: true } },
            },
          });
    const warehouseId = int(raw?.gudang);
    const warehouse =
      warehouseId === null
        ? null
        : await prisma.warehouse.findFirst({
            where: { id: warehouseId, branchId: ctx.branch.id },
            select: { id: true },
          });
    const r = await priceSale(prisma, parseSalesPricing(raw), {
      timezone: ctx.branch.timezone,
      at,
      canPrice: true,
      round: raw?.faktur === true,
      menu: raw?.faktur === true ? "SALE" : "ORDER",
      orderLines: order ? new Map(order.lines.map((l) => [l.id, l])) : undefined,
    });
    return reply({
      lines: r.lines.map((l) => ({
        price: l.unitPrice.toFixed(2),
        discount: discountLabel(l),
        nominal: l.discountPerUnit !== null,
        source: l.discountSource,
        net: l.net.toFixed(2),
      })),
      subtotal: r.subtotal.toFixed(2),
      discount: r.discountAmount.toFixed(2),
      discountText: r.discount,
      tax: r.tax.toFixed(2),
      otherCost: r.otherCost.toFixed(2),
      rounding: r.rounding.toFixed(2),
      total: r.total.toFixed(2),
      warnings: warehouse ? (await stockWarnings(r, warehouse.id)).warnings : [],
    });
  } catch (e) {
    if (e instanceof PosError || e instanceof PurchaseError)
      return Response.json({ message: e.message }, { status: 422 });
    throw e;
  }
}
