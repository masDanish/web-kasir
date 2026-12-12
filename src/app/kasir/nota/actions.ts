"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import { requirePermission } from "@/lib/auth";
import { JournalError } from "@/lib/journal";
import { PosError } from "@/lib/pos-pricing";
import { readReason, voidSale } from "@/lib/pos-void";
import { prisma } from "@/lib/prisma";
import { StockError } from "@/lib/stock";

export async function cancelSale(_prev: Result, form: FormData): Promise<Result> {
  const { user, branch } = await requirePermission("kasir.delete");
  const id = Number(form.get("id"));
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) return { ok: false, message: "Nota tidak valid." };
  try {
    const reason = readReason(form.get("reason"));
    const cab = { id: branch.id, code: branch.code, timezone: branch.timezone };
    const r = await prisma.$transaction((tx) => voidSale(tx, { branch: cab, userId: user.id }, { id, reason }), { timeout: 30_000, maxWait: 10_000 });
    revalidatePath("/kasir", "layout");
    return { ok: true, message: r.alreadyVoided ? `Nota ${r.number} sudah dibatalkan sebelumnya.` : `Nota ${r.number} dibatalkan.` };
  } catch (e) {
    if (e instanceof PosError || e instanceof StockError || e instanceof JournalError) return { ok: false, message: e.message };
    throw e;
  }
}
