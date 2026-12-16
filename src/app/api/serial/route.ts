import { apiContext } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";

// Nomor seri yang ada di satu gudang, untuk dipilih saat barang keluar. Cukup salah satu hak mengeluarkan barang.
const PERMISSIONS = [
  "kasir.create",
  "penjualan.create",
  "penjualan.update",
  "itemkeluar.create",
  "itemkeluar.update",
  "transfer.create",
  "transfer.update",
  "tukarpoin.create",
  "returbeli.create",
];

export async function GET(req: Request) {
  let ctx = null;
  for (const p of PERMISSIONS) if ((ctx = await apiContext(p))) break;
  if (!ctx)
    return Response.json({ message: "Sesi berakhir atau tidak diizinkan. Muat ulang halaman." }, { status: 401 });
  const url = new URL(req.url).searchParams;
  const id = (name: string) => {
    const n = Number(url.get(name));
    return Number.isInteger(n) && n > 0 && n <= 2147483647 ? n : 0;
  };
  const q = (url.get("q") ?? "").trim().toUpperCase().slice(0, 50);
  const rows = await prisma.itemSerial.findMany({
    where: {
      itemId: id("item"),
      status: "IN_STOCK",
      warehouse: { id: id("gudang"), branchId: ctx.branch.id },
      ...(q ? { serialNo: { contains: q } } : {}),
    },
    select: { serialNo: true },
    orderBy: { serialNo: "asc" },
    take: 100,
  });
  return Response.json({ serials: rows.map((r) => r.serialNo) }, { headers: { "Cache-Control": "no-store" } });
}
