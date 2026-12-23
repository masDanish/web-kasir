import { loadItemSheet, sheetRows } from "@/lib/catalog/price-sheet";
import { apiContext } from "@/lib/core/auth";
import { limitedBy } from "@/lib/core/limits";
import { prisma } from "@/lib/core/prisma";

/** Semua harga jual satu item yang bisa diubah, untuk dialog Ubah harga jual di faktur pembelian. */
export async function GET(req: Request) {
  const ctx = await apiContext("item.update");
  if (!ctx)
    return Response.json({ message: "Sesi berakhir atau tidak diizinkan. Muat ulang halaman." }, { status: 401 });
  const id = Number(new URL(req.url).searchParams.get("item"));
  const item = Number.isInteger(id) && id > 0 && id <= 2147483647 ? await loadItemSheet(prisma, id) : null;
  if (!item) return Response.json({ message: "Item tidak ditemukan." }, { status: 404 });
  return Response.json(
    {
      rows: sheetRows(item).map((r) => ({
        key: r.key,
        unit: r.unit,
        label:
          item.priceMode === "BY_LEVEL"
            ? `Level ${r.level}`
            : item.priceMode === "BY_QUANTITY"
              ? `Mulai ${Number(r.minQty)}`
              : "Semua",
        cost: limitedBy(ctx.user.role, "pokokitem") ? null : r.cost.toFixed(2),
        price: r.price?.toFixed(2) ?? "",
      })),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
