import { supplierOptions } from "@/lib/purchase/purchase-catalog";
import { denied, purchaseContext, reply } from "../context";

export async function GET(req: Request) {
  if (!(await purchaseContext())) return denied();
  return reply({ rows: await supplierOptions(new URL(req.url).searchParams.get("q") ?? "") });
}
