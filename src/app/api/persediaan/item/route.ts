import { stockSearch } from "@/lib/stock/stock-catalog";
import { denied, reply } from "../../pembelian/context";
import { readWarehouse, stockContext } from "../context";

export async function GET(req: Request) {
  const ctx = await stockContext();
  if (!ctx) return denied();
  const p = new URL(req.url).searchParams;
  return reply({ items: await stockSearch(p.get("q") ?? "", await readWarehouse(ctx.branch.id, p.get("gudang"))) });
}
