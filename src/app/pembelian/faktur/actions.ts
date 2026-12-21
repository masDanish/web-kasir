"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import {
  INVOICE,
  lockDraft,
  parseDraft,
  PurchaseError,
  readKey,
  readMoney,
  readVoidReason,
} from "@/lib/purchase/purchase";
import { deleteInvoice, postInvoice, saveInvoice, voidInvoice } from "@/lib/purchase/purchase-invoice";
import type { SaveResult } from "../editor";
import { readPrice } from "../input";
import { formMoney, readId, runPurchase, toResult } from "../run";

/** Faktur mengubah stok, harga pokok, pesanan, dan jurnal, jadi semua halaman dibaca ulang. */
const refresh = () => revalidatePath("/", "layout");

export async function saveFaktur(raw: unknown): Promise<SaveResult> {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const isNew = r.id === null || r.id === undefined;
  const res = await runPurchase(isNew ? "pembelian.create" : "pembelian.update", async (tx, ctx) => {
    const d = await saveInvoice(tx, ctx, {
      id: isNew ? null : readId(r.id),
      clientKey: readKey(r.clientKey),
      input: parseDraft(raw),
      orderId: r.orderId === null || r.orderId === undefined ? null : readId(r.orderId),
      dueDate: typeof r.dueDate === "string" && r.dueDate ? r.dueDate : null,
    });
    return { id: d.id, message: `Draf faktur ${d.number} disimpan.` };
  });
  if (res.ok) revalidatePath("/pembelian", "layout");
  return res;
}

export async function postFaktur(_prev: Result, form: FormData): Promise<Result> {
  const res = await runPurchase("pembelian.create", async (tx, ctx) => {
    const id = readId(form.get("id"));
    const { total } = await lockDraft(tx, ctx, INVOICE, id);
    if (!total.eq(readMoney(form.get("seenTotal"), "Total")))
      throw new PurchaseError("Draf ini baru saja diubah. Muat ulang halaman, lalu periksa lagi.");
    const pay = readPrice(String(form.get("amount") ?? ""));
    const r = await postInvoice(tx, ctx, {
      id,
      deposit: readPrice(String(form.get("deposit") ?? "")) ?? "",
      payment: pay !== null && Number(pay) === 0 ? null : formMoney(form, undefined, { cashAccount: true }),
    });
    return { message: `Faktur ${r.number} diposting.` };
  });
  if (res.ok) refresh();
  return toResult(res);
}

export async function hapusFaktur(_prev: Result, form: FormData): Promise<Result> {
  return toResult(
    await runPurchase("pembelian.delete", async (tx, ctx) => {
      await deleteInvoice(tx, ctx, readId(form.get("id")));
      return { message: "Draf faktur dihapus." };
    }),
  );
}

export async function batalFaktur(_prev: Result, form: FormData): Promise<Result> {
  const res = await runPurchase("pembelian.delete", async (tx, ctx) => {
    await voidInvoice(tx, ctx, readId(form.get("id")), readVoidReason(form.get("reason")));
    return { message: "Faktur dibatalkan." };
  });
  if (res.ok) refresh();
  return toResult(res);
}
