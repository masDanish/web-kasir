import { purchaseSearch } from "@/lib/purchase/purchase-catalog";
import { limitedBy } from "@/lib/core/limits";
import { denied, purchaseContext, reply } from "../context";

export async function GET(req: Request) {
  const ctx = await purchaseContext();
  if (!ctx) return denied();
  const p = new URL(req.url).searchParams;
  const hide = limitedBy(ctx.user.role, p.get("untuk") === "pesanan" ? "pokokpesanan" : "pokokbeli");
  return reply({ items: await purchaseSearch(ctx.branch.id, p.get("q") ?? "", hide) });
}
