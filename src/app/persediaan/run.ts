import type { Prisma } from "@/generated/prisma/client";
import { apiContext } from "@/lib/core/auth";
import { JournalError } from "@/lib/accounting/journal";
import { prisma } from "@/lib/core/prisma";
import { PosError } from "@/lib/pos/pos-pricing";
import { PurchaseError } from "@/lib/purchase/purchase";
import { StockError } from "@/lib/stock/stock";
import type { StockCtx } from "@/lib/stock/stock-doc";

type Done<T> = ({ ok: true } & T) | { ok: false; message: string };

/** Periksa hak, jalankan dalam satu transaksi database, dan ubah penolakan aturan menjadi pesan. */
export async function runStock<T extends object>(
  permission: string,
  fn: (tx: Prisma.TransactionClient, ctx: StockCtx) => Promise<T>,
): Promise<Done<T>> {
  const auth = await apiContext(permission);
  if (!auth) return { ok: false, message: "Sesi berakhir atau Anda tidak berhak. Muat ulang halaman." };
  const { user, branch } = auth;
  const ctx: StockCtx = { branch: { id: branch.id, code: branch.code, timezone: branch.timezone }, userId: user.id };
  try {
    return { ok: true, ...(await prisma.$transaction((tx) => fn(tx, ctx), { timeout: 60_000, maxWait: 10_000 })) };
  } catch (e) {
    // tukar poin memakai penolakan PosError;
    // tanggal, uang, dan alasan batal memakai pembaca yang sama dengan pembelian, jadi PurchaseError juga wajar di sini
    if (e instanceof StockError || e instanceof PosError || e instanceof PurchaseError || e instanceof JournalError)
      return { ok: false, message: e.message };
    throw e;
  }
}
