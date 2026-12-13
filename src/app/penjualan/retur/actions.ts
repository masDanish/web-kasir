"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import { parseMoneyInput, readVoidReason } from "@/lib/purchase/purchase";
import { parseSalesReturn, postSalesReturn, voidSalesReturn } from "@/lib/sales/sales-return";
import type { SaveResult } from "../../pembelian/editor";
import { readId, toResult } from "../../pembelian/run";
import { runSales } from "../run";

/** Retur mengubah stok, piutang, dan jurnal, jadi semua halaman dibaca ulang. */
const refresh = () => revalidatePath("/", "layout");

export async function saveRetur(raw: unknown): Promise<SaveResult> {
  const refund = (typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>).refund : null) ?? null;
  const res = await runSales("returjual.create", async (tx, ctx) => {
    const d = await postSalesReturn(tx, ctx, parseSalesReturn(raw), refund === null ? null : parseMoneyInput(refund));
    return { id: d.id, message: `Retur ${d.number} diposting.` };
  });
  if (res.ok) refresh();
  return res;
}

export async function batalRetur(_prev: Result, form: FormData): Promise<Result> {
  const res = await runSales("returjual.delete", async (tx, ctx) => {
    await voidSalesReturn(tx, ctx, readId(form.get("id")), readVoidReason(form.get("reason")));
    return { message: "Retur dibatalkan." };
  });
  if (res.ok) refresh();
  return toResult(res);
}
