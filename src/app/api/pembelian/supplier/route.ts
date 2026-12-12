import { prisma } from "@/lib/prisma";
import { denied, purchaseContext, reply } from "../context";

export async function GET(req: Request) {
  if (!(await purchaseContext())) return denied();
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim().slice(0, 100);
  const like = { contains: q, mode: "insensitive" as const };
  const rows = await prisma.supplier.findMany({
    where: { active: true, ...(q ? { OR: [{ code: like }, { name: like }, { phone: like }] } : {}) },
    orderBy: [{ name: "asc" }, { id: "asc" }], take: 20,
  });
  return reply({ rows: rows.map((s) => ({ id: s.id, name: s.name, info: [s.code, s.phone, s.creditDays ? `kredit ${s.creditDays} hari` : "tunai"].filter(Boolean).join(" · ") })) });
}
