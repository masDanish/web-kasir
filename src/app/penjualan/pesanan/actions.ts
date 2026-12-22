"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Result } from "@/components/action-form";
import { readKey, readMoney, readVoidReason } from "@/lib/purchase/purchase";
import { reviseSalesDoc } from "@/lib/sales/revise";
import { parseSalesDraft, SalesError } from "@/lib/sales/sales";
import {
  closeSalesOrder,
  deleteSalesOrder,
  moveSalesDeposit,
  postSalesOrder,
  saveSalesOrder,
  voidSalesOrder,
} from "@/lib/sales/sales-order";
import type { SaveResult } from "../../pembelian/editor";
import { formMoney, readId, toResult } from "../../pembelian/run";
import { runSales } from "../run";

const refresh = () => revalidatePath("/penjualan", "layout");

export async function savePesanan(raw: unknown): Promise<SaveResult> {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const isNew = r.id === null || r.id === undefined;
  const res = await runSales(isNew ? "pesananjual.create" : "pesananjual.update", async (tx, ctx) => {
    const d = await saveSalesOrder(tx, ctx, {
      id: isNew ? null : readId(r.id),
      clientKey: readKey(r.clientKey),
      input: parseSalesDraft(raw),
      deliveryDate: typeof r.deliveryDate === "string" ? r.deliveryDate : null,
    });
    return { id: d.id, message: `Draf pesanan ${d.number} disimpan.` };
  });
  if (res.ok) refresh();
  return res;
}

export async function postPesanan(_prev: Result, form: FormData): Promise<Result> {
  const res = await runSales("pesananjual.create", async (tx, ctx) => {
    await postSalesOrder(tx, ctx, readId(form.get("id")));
    return { message: "Pesanan diposting." };
  });
  if (res.ok) refresh();
  return toResult(res);
}

export async function hapusPesanan(_prev: Result, form: FormData): Promise<Result> {
  const res = await runSales("pesananjual.delete", async (tx, ctx) => {
    await deleteSalesOrder(tx, ctx, readId(form.get("id")));
    return { message: "Draf pesanan dihapus." };
  });
  // halaman rincian yang sedang terbuka jangan dimuat ulang menjadi "tidak ditemukan"; daftar selalu membaca data baru
  return toResult(res);
}

export async function dpPesanan(_prev: Result, form: FormData): Promise<Result> {
  const res = await runSales("pesananjual.create", async (tx, ctx) => {
    const kind = form.get("kind") === "RETURN" ? "RETURN" : "PAY";
    const d = await moveSalesDeposit(tx, ctx, {
      id: readId(form.get("id")),
      kind,
      money: formMoney(form, undefined, { cashAccount: true }),
      seenBalance: readMoney(form.get("seenBalance"), "Sisa DP"),
    });
    return { message: `${kind === "PAY" ? "Penerimaan" : "Pengembalian"} DP ${d.number} dicatat.` };
  });
  if (res.ok) refresh();
  return toResult(res);
}

export async function tutupPesanan(_prev: Result, form: FormData): Promise<Result> {
  const closed = form.get("closed") === "1";
  const res = await runSales("pesananjual.update", async (tx, ctx) => {
    await closeSalesOrder(tx, ctx, readId(form.get("id")), closed);
    return { message: closed ? "Pesanan ditutup." : "Pesanan dibuka lagi." };
  });
  if (res.ok) refresh();
  return toResult(res);
}

export async function batalPesanan(_prev: Result, form: FormData): Promise<Result> {
  const res = await runSales("pesananjual.delete", async (tx, ctx) => {
    await voidSalesOrder(tx, ctx, readId(form.get("id")), readVoidReason(form.get("reason")));
    return { message: "Pesanan dibatalkan." };
  });
  if (res.ok) refresh();
  return toResult(res);
}

/** Ubah pesanan terposting: dibatalkan, lalu draf baru bernomor baru berisi data yang sama dibuka untuk diubah. */
export async function ubahPesanan(_prev: Result, form: FormData): Promise<Result> {
  const res = await runSales("pesananjual.delete", async (tx, ctx, allow) => {
    if (!allow("pesananjual.create"))
      throw new SalesError("Mengubah pesanan terposting butuh hak membuat pesanan juga.");
    const d = await reviseSalesDoc(tx, ctx, "SALES_ORDER", readId(form.get("id")), readVoidReason(form.get("reason")));
    return { id: d.id, message: `Pesanan ${d.old} dibatalkan, draf ${d.number} dibuka untuk diubah.` };
  });
  if (!res.ok) return toResult(res);
  revalidatePath("/", "layout");
  redirect(`/penjualan/pesanan/${res.id}/ubah`);
}
