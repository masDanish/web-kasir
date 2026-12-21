import { supplierInfo, supplierOptions } from "@/lib/purchase/purchase-catalog";
import { denied, purchaseContext, reply } from "../context";

export async function GET(req: Request) {
  if (!(await purchaseContext())) return denied();
  const id = Number(new URL(req.url).searchParams.get("id"));
  if (Number.isInteger(id) && id > 0 && id <= 2147483647) return reply({ info: await supplierInfo(id) });
  return reply({ rows: await supplierOptions(new URL(req.url).searchParams.get("q") ?? "") });
}
