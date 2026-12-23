"use server";

import { requirePermission } from "@/lib/core/auth";
import { runLimited } from "@/lib/core/limit-scope";
import { limitedBy } from "@/lib/core/limits";
import { guardCommissions } from "@/lib/sales/sales";
import { JournalError } from "@/lib/accounting/journal";
import { holdSale, parseHold, removeHeld } from "@/lib/pos/pos-held";
import { PosError } from "@/lib/pos/pos-pricing";
import { parseSale, postSale } from "@/lib/pos/pos-sale";
import { readPosSettings } from "@/lib/pos/pos-settings";
import { prisma } from "@/lib/core/prisma";
import { StockError } from "@/lib/stock/stock";

export type PayResult =
  | { ok: false; message: string }
  | {
      ok: true;
      documentId: number;
      number: string;
      total: string;
      change: string;
      alreadyPosted: boolean;
      shortages: { code: string; qty: string }[];
      earned: number;
    };

/** Bayar satu keranjang. Aman dikirim ulang dengan clientKey yang sama. */
export async function pay(raw: unknown): Promise<PayResult> {
  const { user, branch } = await requirePermission("kasir.create");
  const cab = { id: branch.id, code: branch.code, timezone: branch.timezone };
  try {
    const input = parseSale(raw);
    await runLimited(user.role, "kasir.create", async () => guardCommissions(input));
    const r = await prisma.$transaction(
      async (tx) => {
        const { taxMode, taxRate } = await readPosSettings(tx, branch.id);
        return postSale(tx, { branch: cab, userId: user.id, canDiscount: false, taxMode, taxRate }, input);
      },
      { timeout: 30_000, maxWait: 10_000 },
    );
    return {
      ok: true,
      documentId: r.documentId,
      number: r.number,
      total: r.total.toFixed(2),
      change: r.change.toFixed(2),
      alreadyPosted: r.alreadyPosted,
      shortages: r.shortages.map((s) => ({ code: s.code, qty: s.qty.toString() })),
      earned: r.earned,
    };
  } catch (e) {
    if (e instanceof PosError || e instanceof StockError || e instanceof JournalError)
      return { ok: false, message: e.message };
    throw e;
  }
}

export type SimpleResult = { ok: true } | { ok: false; message: string };

/** Tahan keranjang sebagai DRAFT. */
export async function hold(raw: unknown): Promise<SimpleResult> {
  const { user, branch } = await requirePermission("kasir.create");
  if (limitedBy(user.role, "kasirpending")) return { ok: false, message: "Role Anda tidak boleh menahan transaksi." };
  const cab = { id: branch.id, code: branch.code, timezone: branch.timezone };
  try {
    const input = parseHold(raw);
    await runLimited(user.role, "kasir.create", async () => guardCommissions(input));
    await prisma.$transaction(
      async (tx) => {
        const { taxMode, taxRate } = await readPosSettings(tx, branch.id);
        return holdSale(tx, { branch: cab, userId: user.id, canDiscount: false, taxMode, taxRate }, input);
      },
      { timeout: 15_000 },
    );
    return { ok: true };
  } catch (e) {
    if (e instanceof PosError) return { ok: false, message: e.message };
    throw e;
  }
}

export async function dropHeld(id: unknown): Promise<SimpleResult> {
  const { user, branch } = await requirePermission("kasir.create");
  if (limitedBy(user.role, "kasirhapus"))
    return { ok: false, message: "Role Anda tidak boleh membuang transaksi yang ditahan." };
  if (typeof id !== "number" || !Number.isInteger(id) || id < 1 || id > 2147483647)
    return { ok: false, message: "Transaksi tidak valid." };
  try {
    await prisma.$transaction((tx) => removeHeld(tx, branch.id, user.id, id));
    return { ok: true };
  } catch (e) {
    if (e instanceof PosError) return { ok: false, message: e.message };
    throw e;
  }
}
