import type { Prisma } from "@/generated/prisma/client";
import { apiContext } from "@/lib/core/auth";
import { runLimited } from "@/lib/core/limit-scope";
import { FinanceError, type FinanceCtx } from "@/lib/accounting/finance";
import { JournalError } from "@/lib/accounting/journal";
import { PosError } from "@/lib/pos/pos-pricing";
import { prisma } from "@/lib/core/prisma";
import { PurchaseError } from "@/lib/purchase/purchase";

type Done<T> = ({ ok: true } & T) | { ok: false; message: string };

/** Periksa hak, jalankan dalam satu transaksi database, dan ubah penolakan aturan menjadi pesan. */
export async function runFinance<T extends object>(
  permission: string,
  fn: (tx: Prisma.TransactionClient, ctx: FinanceCtx) => Promise<T>,
  timeout = 30_000,
): Promise<Done<T>> {
  const auth = await apiContext(permission);
  if (!auth) return { ok: false, message: "Sesi berakhir atau Anda tidak berhak. Muat ulang halaman." };
  const { user, branch } = auth;
  const ctx: FinanceCtx = { branch: { id: branch.id, code: branch.code, timezone: branch.timezone }, userId: user.id };
  try {
    const r = await runLimited(user.role, permission, () =>
      prisma.$transaction((tx) => fn(tx, ctx), { timeout, maxWait: 10_000 }),
    );
    return { ok: true, ...r };
  } catch (e) {
    // uang, tanggal, dan bank memakai pembaca yang sama dengan pembelian dan penjualan, jadi kesalahannya juga wajar di sini
    if (e instanceof FinanceError || e instanceof PurchaseError || e instanceof PosError || e instanceof JournalError)
      return { ok: false, message: e.message };
    throw e;
  }
}
