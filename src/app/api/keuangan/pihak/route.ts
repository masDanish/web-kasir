import { apiContext } from "@/lib/core/auth";
import { partyOptions } from "@/lib/pos/pos-catalog";
import { supplierOptions } from "@/lib/purchase/purchase-catalog";
import { denied, reply } from "../../pembelian/context";

/** Pilihan supplier atau pelanggan untuk pembayaran dan saldo awal; masing-masing dengan haknya sendiri. */
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const supplier = params.get("jenis") === "supplier";
  const q = params.get("q") ?? "";
  const ok =
    (await apiContext(supplier ? "bayarhutang.create" : "bayarpiutang.create")) ??
    (await apiContext(supplier ? "saldohutang.create" : "saldopiutang.create"));
  if (!ok) return denied();
  return reply({ rows: await (supplier ? supplierOptions(q) : partyOptions("pelanggan", q)) });
}
