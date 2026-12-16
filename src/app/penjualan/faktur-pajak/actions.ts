"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import { saveTaxNumber } from "@/lib/sales/tax-invoice";
import { readId, toResult } from "../../pembelian/run";
import { runSales } from "../run";

export async function simpanNomorPajak(_prev: Result, form: FormData): Promise<Result> {
  const res = await runSales("fakturpajak.update", async (tx, ctx) => {
    const number = await saveTaxNumber(tx, ctx.branch.id, {
      id: readId(form.get("id")),
      taxInvoiceNo: String(form.get("taxInvoiceNo") ?? ""),
      taxCode: String(form.get("taxCode") ?? ""),
    });
    return { message: `Data pajak ${number} disimpan.` };
  });
  if (res.ok) revalidatePath("/penjualan", "layout");
  return toResult(res);
}
