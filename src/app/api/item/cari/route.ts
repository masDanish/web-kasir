import { searchItems } from "@/lib/catalog/item-search";
import { apiContext } from "@/lib/core/auth";

// Pencarian item untuk layar transaksi: hanya untuk pengguna yang boleh melihat item.
export async function GET(req: Request) {
  if (!(await apiContext("item.view"))) return Response.json({ message: "Tidak diizinkan" }, { status: 401 });

  const url = new URL(req.url);
  const q = url.searchParams.get("q") ?? "";
  const sell = url.searchParams.get("sell") === "1";
  const items = await searchItems(q, { limit: 20, sellableOnly: sell });
  return Response.json({ items }, { headers: { "Cache-Control": "no-store" } });
}
