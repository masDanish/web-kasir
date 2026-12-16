import { apiContext } from "@/lib/core/auth";

/** Pencarian dan pratinjau pembelian: cukup salah satu hak membuat atau mengubah pesanan atau faktur, atau membuat retur. */
export async function purchaseContext() {
  for (const p of [
    "pesananbeli.create",
    "pesananbeli.update",
    "pembelian.create",
    "pembelian.update",
    "returbeli.create",
  ]) {
    const ctx = await apiContext(p);
    if (ctx) return ctx;
  }
  return null;
}
export const denied = () =>
  Response.json({ message: "Sesi berakhir atau tidak diizinkan. Muat ulang halaman." }, { status: 401 });
export const reply = (body: object) => Response.json(body, { headers: { "Cache-Control": "no-store" } });
