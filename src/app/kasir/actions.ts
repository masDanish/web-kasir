"use server";

import { can, requirePermission } from "@/lib/auth";
import { JournalError } from "@/lib/journal";
import { PosError } from "@/lib/pos-pricing";
import { parseSale, postSale } from "@/lib/pos-sale";
import { prisma } from "@/lib/prisma";
import { StockError } from "@/lib/stock";

export type PayResult =
  | { ok: false; message: string }
  | { ok: true; documentId: number; number: string; total: string; change: string; shortages: { code: string; qty: string }[] };

/** Bayar satu keranjang. Aman dikirim ulang dengan clientKey yang sama. */
export async function pay(raw: unknown): Promise<PayResult> {
  const { user, branch } = await requirePermission("kasir.create");
  const cab = { id: branch.id, code: branch.code, timezone: branch.timezone };
  try {
    const input = parseSale(raw);
    const r = await prisma.$transaction(
      (tx) => postSale(tx, { branch: cab, userId: user.id, canDiscount: can(user.role.permissions, "kasir.update") }, input),
      { timeout: 30_000, maxWait: 10_000 },
    );
    return {
      ok: true, documentId: r.documentId, number: r.number, total: r.total.toFixed(2), change: r.change.toFixed(2),
      shortages: r.shortages.map((s) => ({ code: s.code, qty: s.qty.toString() })),
    };
  } catch (e) {
    if (e instanceof PosError || e instanceof StockError || e instanceof JournalError) return { ok: false, message: e.message };
    throw e;
  }
}
