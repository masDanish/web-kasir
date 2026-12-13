import { apiContext } from "@/lib/core/auth";
import { labelSearch } from "@/lib/label/label-items";
import { denied, reply } from "../../pembelian/context";

// Cari barang untuk dicetak labelnya. Harga dan isi barcode selalu dari database.
export async function GET(req: Request) {
  if (!(await apiContext("label.view"))) return denied();
  return reply({ items: await labelSearch(new URL(req.url).searchParams.get("q") ?? "") });
}
