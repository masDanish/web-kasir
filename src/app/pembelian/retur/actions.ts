"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import { parseMoneyInput, readVoidReason } from "@/lib/purchase/purchase";
import { parseReturn, postReturn, voidReturn } from "@/lib/purchase/purchase-return";
import type { SaveResult } from "../editor";
import { readId, runPurchase, toResult } from "../run";

/** Retur mengubah stok, hutang, dan jurnal, jadi semua halaman dibaca ulang. */
const refresh = () => revalidatePath("/", "layout");

export async function saveRetur(raw: unknown): Promise<SaveResult> {
  const refund = (typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>).refund : null) ?? null;
  const res = await runPurchase("returbeli.create", async (tx, ctx) => {
    const d = await postReturn(tx, ctx, parseReturn(raw), refund === null ? null : parseMoneyInput(refund));
    return { id: d.id, message: `Retur ${d.number} diposting.` };
  });
  if (res.ok) refresh();
  return res;
}

export async function batalRetur(_prev: Result, form: FormData): Promise<Result> {
  const res = await runPurchase("returbeli.delete", async (tx, ctx) => {
    await voidReturn(tx, ctx, readId(form.get("id")), readVoidReason(form.get("reason")));
    return { message: "Retur dibatalkan." };
  });
  if (res.ok) refresh();
  return toResult(res);
}
