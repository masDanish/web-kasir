"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import { requirePermission } from "@/lib/core/auth";
import { JournalError } from "@/lib/accounting/journal";
import { PosError } from "@/lib/pos/pos-pricing";
import { readReason, voidSale } from "@/lib/pos/pos-void";
import { prisma } from "@/lib/core/prisma";
import { StockError } from "@/lib/stock/stock";

export async function cancelSale(_prev: Result, form: FormData): Promise<Result> {
  const { user, branch } = await requirePermission("kasir.delete");
  const id = Number(form.get("id"));
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) return { ok: false, message: "Nota tidak valid." };
  try {
    const reason = readReason(form.get("reason"));
    const cab = { id: branch.id, code: branch.code, timezone: branch.timezone };
    const r = await prisma.$transaction((tx) => voidSale(tx, { branch: cab, userId: user.id }, { id, reason }), {
      timeout: 30_000,
      maxWait: 10_000,
    });
    revalidatePath("/kasir", "layout");
    return {
      ok: true,
      message: r.alreadyVoided ? `Nota ${r.number} sudah dibatalkan sebelumnya.` : `Nota ${r.number} dibatalkan.`,
    };
  } catch (e) {
    if (e instanceof PosError || e instanceof StockError || e instanceof JournalError)
      return { ok: false, message: e.message };
    throw e;
  }
}
