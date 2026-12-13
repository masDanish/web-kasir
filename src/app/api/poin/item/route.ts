import { apiContext } from "@/lib/core/auth";
import { stockSearch } from "@/lib/stock/stock-catalog";
import { denied, reply } from "../../pembelian/context";

// Cari barang untuk dijadikan hadiah.
export async function GET(req: Request) {
  if (!(await apiContext("poin.update"))) return denied();
  return reply({ items: await stockSearch(new URL(req.url).searchParams.get("q") ?? "", null) });
}
