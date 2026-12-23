import { limitedBy } from "@/lib/core/limits";
import { stockSearch } from "@/lib/stock/stock-catalog";
import { denied, reply } from "../../pembelian/context";
import { readWarehouse, stockContext } from "../context";

export async function GET(req: Request) {
  const ctx = await stockContext();
  if (!ctx) return denied();
  const p = new URL(req.url).searchParams;
  // rakitan=1: item keluar, rakitan boleh dipilih dan yang keluar komponennya
  const warehouseId = await readWarehouse(ctx.branch.id, p.get("gudang"));
  const role = ctx.user.role;
  const hide = {
    cost: limitedBy(role, p.get("jenis") === "TRANSFER" ? "hargatransfer" : "pokokmasuk"),
    stock: limitedBy(role, "stokcari"),
  };
  return reply({ items: await stockSearch(p.get("q") ?? "", warehouseId, p.get("rakitan") === "1", hide) });
}
