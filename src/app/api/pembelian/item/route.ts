import { purchaseSearch } from "@/lib/purchase-catalog";
import { denied, purchaseContext, reply } from "../context";

export async function GET(req: Request) {
  const ctx = await purchaseContext();
  if (!ctx) return denied();
  return reply({ items: await purchaseSearch(ctx.branch.id, new URL(req.url).searchParams.get("q") ?? "") });
}
