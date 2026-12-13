// Aturan rakitan (murni, tanpa database agar bisa diuji).
import { Prisma } from "../../generated/prisma/client";

const D = Prisma.Decimal;

/** Komponen per rakitan: rakitan -> daftar id komponen. */
export type Edges = Map<number, number[]>;

/** True bila menambah komponen ini membuat rakitan melingkar (termasuk memakai dirinya sendiri). */
export function wouldCreateCycle(edges: Edges, assemblyId: number, componentId: number): boolean {
  if (assemblyId === componentId) return true;
  const seen = new Set<number>();
  const stack = [componentId];
  while (stack.length > 0) {
    const n = stack.pop() as number;
    if (n === assemblyId) return true;
    if (seen.has(n)) continue;
    seen.add(n);
    for (const next of edges.get(n) ?? []) stack.push(next);
  }
  return false;
}

export type Parts = Map<number, { componentId: number; qty: string }[]>;

/**
 * Uraikan rakitan menjadi barang akhir (daun) dalam satuan dasar.
 * Dipakai transaksi: jual 2 rakitan = kurangi stok tiap daun sebesar hasil di sini.
 */
export function explodeAssembly(parts: Parts, rootId: number, qty: string, depth = 0): Map<number, Prisma.Decimal> {
  if (depth > 20) throw new Error("Rakitan terlalu dalam atau melingkar.");
  const out = new Map<number, Prisma.Decimal>();
  const children = parts.get(rootId);
  if (!children || children.length === 0) {
    out.set(rootId, new D(qty));
    return out;
  }
  for (const c of children) {
    const sub = explodeAssembly(parts, c.componentId, new D(qty).mul(new D(c.qty)).toString(), depth + 1);
    for (const [id, q] of sub) out.set(id, (out.get(id) ?? new D(0)).plus(q));
  }
  return out;
}
