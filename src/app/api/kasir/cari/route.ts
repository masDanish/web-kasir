import { apiContext } from "@/lib/core/auth";
import { limitedBy } from "@/lib/core/limits";
import { posSearch } from "@/lib/pos/pos-catalog";
import { prisma } from "@/lib/core/prisma";

// Pencarian item untuk layar kasir: harga umum, satuan, gambar, dan stok gudang yang dipilih.
export async function GET(req: Request) {
  const ctx = await apiContext("kasir.create");
  if (!ctx)
    return Response.json({ message: "Sesi berakhir atau tidak diizinkan. Muat ulang halaman." }, { status: 401 });
  const params = new URL(req.url).searchParams;
  const wh = Number(params.get("gudang"));
  const ok =
    Number.isInteger(wh) &&
    wh > 0 &&
    wh <= 2147483647 &&
    (await prisma.warehouse.count({ where: { id: wh, branchId: ctx.branch.id, active: true } })) > 0;
  if (!ok) return Response.json({ message: "Gudang tidak valid." }, { status: 400 });
  const items = await posSearch(params.get("q") ?? "", wh);
  if (limitedBy(ctx.user.role, "stokcari")) for (const i of items) i.stock = null;
  return Response.json({ items }, { headers: { "Cache-Control": "no-store" } });
}
