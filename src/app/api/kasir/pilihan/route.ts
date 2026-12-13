import { apiContext } from "@/lib/core/auth";
import { partyOptions } from "@/lib/pos/pos-catalog";

// Pilihan pelanggan atau sales untuk layar kasir.
export async function GET(req: Request) {
  const ctx = await apiContext("kasir.create");
  if (!ctx)
    return Response.json({ message: "Sesi berakhir atau tidak diizinkan. Muat ulang halaman." }, { status: 401 });
  const params = new URL(req.url).searchParams;
  const rows = await partyOptions(params.get("jenis") === "sales" ? "sales" : "pelanggan", params.get("q") ?? "");
  return Response.json({ rows }, { headers: { "Cache-Control": "no-store" } });
}
