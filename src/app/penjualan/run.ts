import type { Prisma } from "@/generated/prisma/client";
import { apiContext, can } from "@/lib/core/auth";
import { runLimited } from "@/lib/core/limit-scope";
import { limitedBy } from "@/lib/core/limits";
import { JournalError } from "@/lib/accounting/journal";
import { PosError } from "@/lib/pos/pos-pricing";
import { prisma } from "@/lib/core/prisma";
import { PurchaseError } from "@/lib/purchase/purchase";
import type { SalesCtx } from "@/lib/sales/sales";
import { StockError } from "@/lib/stock/stock";

type Done<T> = ({ ok: true } & T) | { ok: false; message: string };

/** Periksa hak, jalankan dalam satu transaksi database, dan ubah penolakan aturan menjadi pesan. */
export async function runSales<T extends object>(
  permission: string,
  fn: (tx: Prisma.TransactionClient, ctx: SalesCtx, allow: (permission: string) => boolean) => Promise<T>,
): Promise<Done<T>> {
  const auth = await apiContext(permission);
  if (!auth) return { ok: false, message: "Sesi berakhir atau Anda tidak berhak. Muat ulang halaman." };
  const { user, branch } = auth;
  const allow = (p: string) => can(user.role.permissions, p);
  const ctx: SalesCtx = {
    branch: { id: branch.id, code: branch.code, timezone: branch.timezone },
    userId: user.id,
    canPrice: allow("hargajual.update") && !limitedBy(user.role, "harga"),
    canDiscount: allow("hargajual.update") && !limitedBy(user.role, "potongan"),
  };
  try {
    return {
      ok: true,
      ...(await runLimited(user.role, permission, () =>
        prisma.$transaction((tx) => fn(tx, ctx, allow), { timeout: 30_000, maxWait: 10_000 }),
      )),
    };
  } catch (e) {
    // isian uang, tanggal, dan alasan batal memakai pembaca yang sama dengan pembelian, jadi PurchaseError juga wajar di sini
    if (e instanceof PosError || e instanceof PurchaseError || e instanceof StockError || e instanceof JournalError)
      return { ok: false, message: e.message };
    throw e;
  }
}
