"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Result } from "@/components/action-form";
import { readKey, readMoney, readVoidReason } from "@/lib/purchase/purchase";
import { lockSales, parseSalesDraft, SALES_INVOICE, SalesError } from "@/lib/sales/sales";
import {
  deleteSalesInvoice,
  parseSaleMoney,
  postSalesInvoice,
  saveSalesInvoice,
  voidSalesInvoice,
} from "@/lib/sales/sales-invoice";
import { reviseSalesDoc } from "@/lib/sales/revise";
import type { SaveResult } from "../../pembelian/editor";
import { readPrice } from "../../pembelian/input";
import { readId, toResult } from "../../pembelian/run";
import { runSales } from "../run";

/** Faktur mengubah stok, piutang, pesanan, dan jurnal, jadi semua halaman dibaca ulang. */
const refresh = () => revalidatePath("/", "layout");

const readJson = (v: FormDataEntryValue | null): unknown => {
  try {
    return JSON.parse(String(v ?? "[]"));
  } catch {
    return null;
  }
};

export async function saveFaktur(raw: unknown): Promise<SaveResult> {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const isNew = r.id === null || r.id === undefined;
  const res = await runSales(isNew ? "penjualan.create" : "penjualan.update", async (tx, ctx) => {
    const d = await saveSalesInvoice(tx, ctx, {
      id: isNew ? null : readId(r.id),
      clientKey: readKey(r.clientKey),
      input: parseSalesDraft(raw),
      orderId: r.orderId === null || r.orderId === undefined ? null : readId(r.orderId),
      dueDate: typeof r.dueDate === "string" && r.dueDate ? r.dueDate : null,
    });
    return { id: d.id, message: `Draf faktur ${d.number} disimpan.` };
  });
  if (res.ok) revalidatePath("/penjualan", "layout");
  return res;
}

export async function postFaktur(_prev: Result, form: FormData): Promise<Result> {
  const res = await runSales("penjualan.create", async (tx, ctx, allow) => {
    const id = readId(form.get("id"));
    const { total } = await lockSales(tx, ctx, SALES_INVOICE, id);
    if (!total.eq(readMoney(form.get("seenTotal"), "Total")))
      throw new SalesError("Draf ini baru saja diubah. Muat ulang halaman, lalu periksa lagi.");
    const r = await postSalesInvoice(tx, ctx, {
      id,
      deposit: readPrice(String(form.get("deposit") ?? "")) ?? "",
      payment: parseSaleMoney(readJson(form.get("payments"))),
      overrideCredit: form.get("izin") === "1" && allow("limitkredit.update"),
    });
    const short = r.shortages
      .map((s) => `${s.code} kurang ${Number(s.qty).toLocaleString("id-ID", { maximumFractionDigits: 4 })}`)
      .join(", ");
    return { message: `Faktur ${r.number} diposting.${short && ` Stok minus: ${short}.`}` };
  });
  // ditolak pun dibaca ulang: piutang pelanggan atau sisa DP mungkin baru berubah oleh pengguna lain
  refresh();
  return toResult(res);
}

export async function hapusFaktur(_prev: Result, form: FormData): Promise<Result> {
  return toResult(
    await runSales("penjualan.delete", async (tx, ctx) => {
      await deleteSalesInvoice(tx, ctx, readId(form.get("id")));
      return { message: "Draf faktur dihapus." };
    }),
  );
}

export async function batalFaktur(_prev: Result, form: FormData): Promise<Result> {
  const res = await runSales("penjualan.delete", async (tx, ctx) => {
    await voidSalesInvoice(tx, ctx, readId(form.get("id")), readVoidReason(form.get("reason")));
    return { message: "Faktur dibatalkan." };
  });
  if (res.ok) refresh();
  return toResult(res);
}

/** Ubah faktur terposting: dibatalkan, lalu draf baru bernomor baru berisi data yang sama dibuka untuk diubah. */
export async function ubahFaktur(_prev: Result, form: FormData): Promise<Result> {
  const res = await runSales("penjualan.delete", async (tx, ctx, allow) => {
    if (!allow("penjualan.create")) throw new SalesError("Mengubah faktur terposting butuh hak membuat faktur juga.");
    const d = await reviseSalesDoc(tx, ctx, "SALE", readId(form.get("id")), readVoidReason(form.get("reason")));
    return { id: d.id, message: `Faktur ${d.old} dibatalkan, draf ${d.number} dibuka untuk diubah.` };
  });
  if (!res.ok) return toResult(res);
  refresh();
  redirect(`/penjualan/faktur/${res.id}/ubah`);
}
