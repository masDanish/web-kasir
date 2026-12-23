import { posSearch } from "@/lib/pos/pos-catalog";
import { prisma } from "@/lib/core/prisma";
import { limitedBy } from "@/lib/core/limits";
import { denied, reply } from "../../pembelian/context";
import { salesContext } from "../context";

const angka = (v: string) => Number(v).toLocaleString("id-ID", { maximumFractionDigits: 4 });

// Pencarian item bergambar untuk pesanan dan faktur penjualan, dengan stok gudang yang dipilih.
export async function GET(req: Request) {
  const ctx = await salesContext();
  if (!ctx) return denied();
  const params = new URL(req.url).searchParams;
  const wh = Number(params.get("gudang"));
  const ok =
    Number.isInteger(wh) &&
    wh > 0 &&
    wh <= 2147483647 &&
    (await prisma.warehouse.count({ where: { id: wh, branchId: ctx.branch.id } })) > 0;
  if (!ok) return Response.json({ message: "Gudang tidak valid." }, { status: 400 });
  const items = await posSearch(params.get("q") ?? "", wh);
  const hidePrice = limitedBy(ctx.user.role, "jualcari");
  const hideStock = limitedBy(ctx.user.role, "stokcari");
  return reply({
    items: items.map((i) => {
      const unit = i.units.find((u) => u.id === i.unitId) ?? i.units[0];
      return {
        ...i,
        units: hidePrice ? i.units.map((u) => ({ ...u, price: null })) : i.units,
        stock: hideStock ? null : i.stock,
        info: [
          hidePrice ? unit.name : unit.price === null ? "harga belum diatur" : `Rp${angka(unit.price)} / ${unit.name}`,
          !hideStock && i.stock !== null && `stok ${angka(i.stock)}`,
        ]
          .filter(Boolean)
          .join(" · "),
      };
    }),
  });
}
