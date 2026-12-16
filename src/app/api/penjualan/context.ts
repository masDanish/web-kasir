import { apiContext } from "@/lib/core/auth";

/** Pencarian dan pratinjau penjualan: cukup salah satu hak membuat atau mengubah pesanan atau faktur, atau membuat retur. */
export async function salesContext() {
  for (const p of [
    "pesananjual.create",
    "pesananjual.update",
    "penjualan.create",
    "penjualan.update",
    "returjual.create",
  ]) {
    const ctx = await apiContext(p);
    if (ctx) return ctx;
  }
  return null;
}
