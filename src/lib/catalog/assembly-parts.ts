// Susunan rakitan dari database, dipakai penjualan (kasir dan faktur) dan item keluar.
import type { Prisma } from "../../generated/prisma/client";
import type { Parts } from "./assembly";

/** Susunan rakitan yang dibutuhkan, dimuat bertingkat sampai komponen terbawah. */
export async function loadAssemblyParts(tx: Prisma.TransactionClient, rootIds: number[]): Promise<Parts> {
  const parts: Parts = new Map();
  let next = [...new Set(rootIds)];
  while (next.length > 0) {
    const rows = await tx.assemblyPart.findMany({
      where: { assemblyId: { in: next } },
      orderBy: { componentId: "asc" },
    });
    for (const id of next)
      parts.set(
        id,
        rows.filter((r) => r.assemblyId === id).map((r) => ({ componentId: r.componentId, qty: r.qty.toString() })),
      );
    next = [...new Set(rows.map((r) => r.componentId))].filter((id) => !parts.has(id));
  }
  return parts;
}
