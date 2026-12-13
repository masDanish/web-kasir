import { getSession } from "@/lib/core/session";
import { prisma } from "@/lib/core/prisma";

// Gambar hanya untuk pengguna yang sudah login (kasir perlu melihatnya saat transaksi).
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return new Response("Tidak diizinkan", { status: 401 });

  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id) || id <= 0) return new Response("Tidak ditemukan", { status: 404 });
  const row = await prisma.itemImage.findUnique({ where: { itemId: id } });
  if (!row) return new Response("Tidak ditemukan", { status: 404 });

  const etag = `"${row.updatedAt.getTime()}"`;
  const headers = {
    "Content-Type": row.mime,
    ETag: etag,
    "Cache-Control": "private, max-age=3600",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "Content-Disposition": "inline",
  };
  if (req.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
  return new Response(new Uint8Array(row.data), { headers });
}
