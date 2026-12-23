import { prisma } from "@/lib/core/prisma";
import { purchaseItems } from "@/lib/purchase/purchase-catalog";
import { listLowStock } from "@/lib/stock/stock-report";
import { limitedBy } from "@/lib/core/limits";
import { denied, purchaseContext, reply } from "../context";

const MAX = 200;

/** Barang di bawah atau tepat di stok minimum, beserta data yang diperlukan untuk memesannya. */
export async function GET(req: Request) {
  const ctx = await purchaseContext();
  if (!ctx) return denied();
  const p = new URL(req.url).searchParams;
  const id = (k: string) => (/^\d{1,9}$/.test(p.get(k) ?? "") ? Number(p.get(k)) : null);
  const rows = await listLowStock(
    prisma,
    {
      branchId: ctx.branch.id,
      warehouseId: id("gudang"),
      categoryId: null,
      supplierId: id("supplier"),
      q: (p.get("q") ?? "").trim().slice(0, 100),
    },
    { skip: 0, take: MAX + 1 },
  );
  const items = new Map(
    (
      await purchaseItems(
        prisma,
        ctx.branch.id,
        rows.map((r) => r.id),
        limitedBy(ctx.user.role, "pokokpesanan"),
      )
    ).map((i) => [i.itemId, i]),
  );
  return reply({
    more: rows.length > MAX,
    rows: rows.slice(0, MAX).flatMap((r) => {
      const item = items.get(r.id);
      return item && !item.blocked && Number(r.minimum) > 0
        ? [{ item, stock: r.stock, minimum: r.minimum, unit: r.unit, supplier: r.supplier }]
        : [];
    }),
  });
}
