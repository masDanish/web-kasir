import { limitedBy } from "@/lib/core/limits";
import { prisma } from "@/lib/core/prisma";
import { customerReceivable } from "@/lib/sales/receivable";
import { denied, reply } from "../../pembelian/context";
import { salesContext } from "../context";

const int = (v: string | null) => {
  const n = Number(v);
  return Number.isSafeInteger(n) && n > 0 && n <= 2147483647 ? n : null;
};

/**
 * Keterangan di formulir penjualan, seperti panel pelanggan dan tombol Lihat Harga di iPOS.
 * ?pelanggan=<id>: alamat, kontak, limit, dan piutang semua cabang. ?satuan=<id>: daftar harga per level dan jumlah.
 */
export async function GET(req: Request) {
  const ctx = await salesContext();
  if (!ctx) return denied();
  const params = new URL(req.url).searchParams;
  const customerId = int(params.get("pelanggan"));
  if (customerId !== null) {
    const c = await prisma.customer.findUnique({
      where: { id: customerId },
      select: {
        name: true,
        address: true,
        city: true,
        phone: true,
        contactPerson: true,
        note: true,
        creditLimit: true,
        creditDays: true,
        group: { select: { name: true } },
        salesperson: { select: { id: true, name: true, active: true, commissionSystem: true } },
      },
    });
    if (!c) return Response.json({ message: "Pelanggan tidak ditemukan." }, { status: 404 });
    return reply({
      name: c.name,
      address: [c.address, c.city].filter(Boolean).join(", ") || null,
      phone: c.phone,
      contact: c.contactPerson,
      note: c.note,
      group: c.group?.name ?? null,
      creditLimit: c.creditLimit.toFixed(2),
      creditDays: c.creditDays,
      receivable: (await customerReceivable(prisma, customerId)).toFixed(2),
      salesperson:
        c.salesperson && c.salesperson.active
          ? { id: c.salesperson.id, name: c.salesperson.name, manual: c.salesperson.commissionSystem === "NONE" }
          : null,
    });
  }
  const unitId = int(params.get("satuan"));
  if (unitId !== null && !limitedBy(ctx.user.role, "jualcari")) {
    const prices = await prisma.itemPrice.findMany({
      where: { itemUnitId: unitId },
      orderBy: [{ level: "asc" }, { minQty: "asc" }],
      select: { level: true, minQty: true, price: true },
    });
    return reply({
      rows: prices.map((p) => ({ level: p.level, minQty: p.minQty.toString(), price: p.price.toFixed(2) })),
    });
  }
  return Response.json({ message: "Permintaan tidak dikenal." }, { status: 400 });
}
