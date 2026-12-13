import { apiContext, can } from "@/lib/core/auth";
import { quoteCart } from "@/lib/pos/pos-catalog";
import { parseCart, PosError } from "@/lib/pos/pos-pricing";
import { readPosSettings } from "@/lib/pos/pos-settings";
import { prisma } from "@/lib/core/prisma";

// Hitung keranjang. Hanya membaca; tidak ada yang disimpan.
export async function POST(req: Request) {
  const ctx = await apiContext("kasir.create");
  if (!ctx)
    return Response.json({ message: "Sesi berakhir atau tidak diizinkan. Muat ulang halaman." }, { status: 401 });
  try {
    const body: unknown = await req.json().catch(() => null);
    const cart = parseCart(body);
    const wh = (body as { warehouseId?: unknown }).warehouseId;
    const warehouse =
      typeof wh === "number" && Number.isInteger(wh) && wh > 0 && wh <= 2147483647
        ? await prisma.warehouse.findFirst({ where: { id: wh, branchId: ctx.branch.id, active: true } })
        : null;
    if (!warehouse) throw new PosError("Gudang tidak valid.");
    const { taxMode, taxRate } = await readPosSettings(prisma, ctx.branch.id);
    const quote = await quoteCart(cart, {
      timezone: ctx.branch.timezone,
      warehouseId: warehouse.id,
      canDiscount: can(ctx.user.role.permissions, "kasir.update"),
      taxMode,
      taxRate,
    });
    return Response.json(quote, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof PosError) return Response.json({ message: e.message }, { status: 422 });
    throw e;
  }
}
