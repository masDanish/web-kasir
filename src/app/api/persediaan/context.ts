import { apiContext } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";

/** Pencarian dan pratinjau persediaan: cukup salah satu hak membuat atau mengubah dokumen persediaan. */
export async function stockContext() {
  for (const m of ["itemmasuk", "itemkeluar", "transfer", "opname"])
    for (const a of ["create", "update"]) {
      const ctx = await apiContext(`${m}.${a}`);
      if (ctx) return ctx;
    }
  return null;
}

/** Gudang cabang ini; gudang cabang lain dianggap tidak ada. */
export async function readWarehouse(branchId: number, raw: unknown): Promise<number | null> {
  const id = Number(raw);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) return null;
  return (
    (await prisma.warehouse.findFirst({ where: { id, branchId, isTransit: false }, select: { id: true } }))?.id ?? null
  );
}
