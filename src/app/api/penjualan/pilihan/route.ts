import { partyOptions } from "@/lib/pos/pos-catalog";
import { denied, reply } from "../../pembelian/context";
import { salesContext } from "../context";

export async function GET(req: Request) {
  if (!(await salesContext())) return denied();
  const params = new URL(req.url).searchParams;
  return reply({
    rows: await partyOptions(params.get("jenis") === "sales" ? "sales" : "pelanggan", params.get("q") ?? ""),
  });
}
