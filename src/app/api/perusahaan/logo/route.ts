import { LOGO_KEY } from "@/lib/core/appearance";
import { prisma } from "@/lib/core/prisma";
import { getSession } from "@/lib/core/session";

// Logo usaha di kop laporan. Alamatnya memakai ?v=<waktu ubah>, jadi logo baru selalu terambil walaupun disimpan browser.
export async function GET() {
  if (!(await getSession())) return new Response("Tidak diizinkan", { status: 401 });
  const row = await prisma.appImage.findUnique({ where: { key: LOGO_KEY } });
  if (!row) return new Response("Tidak ditemukan", { status: 404 });
  return new Response(new Uint8Array(row.data), {
    headers: {
      "Content-Type": row.mime,
      "Cache-Control": "private, max-age=86400",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}
