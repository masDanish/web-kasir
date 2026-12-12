import { purchaseSearch } from "@/lib/purchase-catalog";
import { denied, purchaseContext, reply } from "../context";

export async function GET(req: Request) {
  if (!(await purchaseContext())) return denied();
  return reply({ items: await purchaseSearch(new URL(req.url).searchParams.get("q") ?? "") });
}
