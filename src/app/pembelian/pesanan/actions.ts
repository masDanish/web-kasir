"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import { parseDraft, readKey, readMoney, readVoidReason } from "@/lib/purchase/purchase";
import { closeOrder, deleteOrder, moveDeposit, postOrder, saveOrder, voidOrder } from "@/lib/purchase/purchase-order";
import type { SaveResult } from "../editor";
import { formMoney, readId, runPurchase, toResult } from "../run";

const refresh = () => revalidatePath("/pembelian", "layout");

export async function savePesanan(raw: unknown): Promise<SaveResult> {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const isNew = r.id === null || r.id === undefined;
  const res = await runPurchase(isNew ? "pesananbeli.create" : "pesananbeli.update", async (tx, ctx) => {
    const d = await saveOrder(tx, ctx, {
      id: isNew ? null : readId(r.id),
      clientKey: readKey(r.clientKey),
      input: parseDraft(raw),
      deliveryDate: typeof r.deliveryDate === "string" ? r.deliveryDate : null,
    });
    return { id: d.id, message: `Draf pesanan ${d.number} disimpan.` };
  });
  if (res.ok) refresh();
  return res;
}

export async function postPesanan(_prev: Result, form: FormData): Promise<Result> {
  const res = await runPurchase("pesananbeli.create", async (tx, ctx) => {
    await postOrder(tx, ctx, readId(form.get("id")));
    return { message: "Pesanan diposting." };
  });
  if (res.ok) refresh();
  return toResult(res);
}

export async function hapusPesanan(_prev: Result, form: FormData): Promise<Result> {
  const res = await runPurchase("pesananbeli.delete", async (tx, ctx) => {
    await deleteOrder(tx, ctx, readId(form.get("id")));
    return { message: "Draf pesanan dihapus." };
  });
  // halaman rincian yang sedang terbuka jangan dimuat ulang menjadi "tidak ditemukan"; daftar selalu membaca data baru
  return toResult(res);
}

export async function dpPesanan(_prev: Result, form: FormData): Promise<Result> {
  const res = await runPurchase("pesananbeli.create", async (tx, ctx) => {
    const kind = form.get("kind") === "RETURN" ? "RETURN" : "PAY";
    const d = await moveDeposit(tx, ctx, {
      id: readId(form.get("id")),
      kind,
      money: formMoney(form, undefined, { cashAccount: true }),
      seenBalance: readMoney(form.get("seenBalance"), "Sisa DP"),
    });
    return { message: `${kind === "PAY" ? "Pembayaran" : "Pengembalian"} DP ${d.number} dicatat.` };
  });
  if (res.ok) refresh();
  return toResult(res);
}

export async function tutupPesanan(_prev: Result, form: FormData): Promise<Result> {
  const closed = form.get("closed") === "1";
  const res = await runPurchase("pesananbeli.update", async (tx, ctx) => {
    await closeOrder(tx, ctx, readId(form.get("id")), closed);
    return { message: closed ? "Pesanan ditutup." : "Pesanan dibuka lagi." };
  });
  if (res.ok) refresh();
  return toResult(res);
}

export async function batalPesanan(_prev: Result, form: FormData): Promise<Result> {
  const res = await runPurchase("pesananbeli.delete", async (tx, ctx) => {
    await voidOrder(tx, ctx, readId(form.get("id")), readVoidReason(form.get("reason")));
    return { message: "Pesanan dibatalkan." };
  });
  if (res.ok) refresh();
  return toResult(res);
}
