import { apiContext } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

// Pilihan pelanggan atau sales untuk layar kasir (20 teratas, hanya yang aktif).
export async function GET(req: Request) {
  const ctx = await apiContext("kasir.create");
  if (!ctx) return Response.json({ message: "Sesi berakhir atau tidak diizinkan. Muat ulang halaman." }, { status: 401 });
  const params = new URL(req.url).searchParams;
  const q = (params.get("q") ?? "").trim().slice(0, 100);
  const like = { contains: q, mode: "insensitive" as const };
  const query = {
    where: { active: true, ...(q ? { OR: [{ code: like }, { name: like }, { phone: like }] } : {}) },
    orderBy: [{ name: "asc" as const }, { id: "asc" as const }],
    take: 20,
  };
  const rows = params.get("jenis") === "sales"
    ? (await prisma.salesperson.findMany(query)).map((s) => ({ id: s.id, name: s.name, info: s.code }))
    : (await prisma.customer.findMany({ ...query, include: { group: true } })).map((c) => ({ id: c.id, name: c.name, info: [c.code, c.phone, c.group?.name].filter(Boolean).join(" · ") }));
  return Response.json({ rows }, { headers: { "Cache-Control": "no-store" } });
}
