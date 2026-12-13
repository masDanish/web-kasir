import { apiContext } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";
import { pointBalance, readPointRule } from "@/lib/points/points";

// Saldo poin seorang pelanggan dan nilai tukarnya, untuk dialog bayar. Saat dibayar saldonya diperiksa lagi.
export async function GET(req: Request) {
  const ctx = await apiContext("kasir.create");
  if (!ctx)
    return Response.json({ message: "Sesi berakhir atau tidak diizinkan. Muat ulang halaman." }, { status: 401 });
  const id = Number(new URL(req.url).searchParams.get("pelanggan"));
  if (!Number.isInteger(id) || id < 1 || id > 2147483647)
    return Response.json({ message: "Pelanggan tidak valid." }, { status: 400 });
  const [balance, rule] = [await pointBalance(prisma, id), await readPointRule(prisma)];
  return Response.json({ balance, payValue: rule.payValue }, { headers: { "Cache-Control": "no-store" } });
}
