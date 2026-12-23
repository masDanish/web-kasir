import { LOGO_KEY } from "@/lib/core/appearance";
import { prisma } from "@/lib/core/prisma";
import { receiptLogoKey } from "@/lib/pos/pos-settings";
import { getSession } from "@/lib/core/session";

// Logo usaha di kop laporan. Alamatnya memakai ?v=<waktu ubah>, jadi logo baru selalu terambil walaupun disimpan browser.
// ?struk=1 = logo struk cabang yang sedang dipakai.
export async function GET(req: Request) {
  const session = await getSession();
  if (!session) return new Response("Tidak diizinkan", { status: 401 });
  const receipt = new URL(req.url).searchParams.get("struk") === "1";
  if (receipt && !session.branchId) return new Response("Tidak ditemukan", { status: 404 });
  const key = receipt ? receiptLogoKey(session.branchId!) : LOGO_KEY;
  const row = await prisma.appImage.findUnique({ where: { key } });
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
