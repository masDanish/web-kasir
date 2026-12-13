import { apiContext } from "@/lib/core/auth";
import { listHeld, loadHeld } from "@/lib/pos/pos-held";
import { prisma } from "@/lib/core/prisma";

// Transaksi ditahan milik kasir ini. Tanpa id: daftar. Dengan id: isi untuk dikembalikan ke keranjang.
export async function GET(req: Request) {
  const ctx = await apiContext("kasir.create");
  if (!ctx)
    return Response.json({ message: "Sesi berakhir atau tidak diizinkan. Muat ulang halaman." }, { status: 401 });
  const headers = { "Cache-Control": "no-store" };
  const raw = new URL(req.url).searchParams.get("id");
  if (raw === null) return Response.json({ rows: await listHeld(prisma, ctx.branch.id, ctx.user.id) }, { headers });
  const id = Number(raw);
  const cart =
    Number.isInteger(id) && id > 0 && id <= 2147483647 ? await loadHeld(prisma, ctx.branch.id, ctx.user.id, id) : null;
  if (!cart) return Response.json({ message: "Transaksi ditahan tidak ditemukan." }, { status: 404 });
  return Response.json({ cart }, { headers });
}
