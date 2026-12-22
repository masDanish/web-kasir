"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { apiContext } from "@/lib/core/auth";
import { reviseStockDoc } from "@/lib/stock/stock-revise";
import type { Result } from "@/components/action-form";
import { readKey, readVoidReason } from "@/lib/purchase/purchase";
import { StockError } from "@/lib/stock/stock";
import { draftStamp } from "@/lib/stock/stock-catalog";
import {
  deleteStockDraft,
  lockStockDraft,
  parseStockDraft,
  postItemIn,
  postItemOut,
  saveStockDraft,
  STOCK_DOC,
  voidStockDoc,
  type FormType,
} from "@/lib/stock/stock-doc";
import { postTransfer, receiveTransfer, rejectTransfer, voidTransfer } from "@/lib/stock/stock-send";
import type { SaveResult } from "../pembelian/editor";
import { readId, toResult } from "../pembelian/run";
import { KINDS } from "./kinds";
import { runStock } from "./run";

/** Dokumen persediaan mengubah stok dan jurnal, jadi semua halaman dibaca ulang. */
const refresh = () => revalidatePath("/", "layout");
/** Jenis dokumen dari browser menentukan hak yang diperiksa dan dokumen yang dicari, jadi hanya nilai yang dikenal yang diterima. */
const readType = (v: unknown): FormType | null =>
  typeof v === "string" && Object.hasOwn(KINDS, v) ? (v as FormType) : null;
const UNKNOWN = { ok: false as const, message: "Jenis dokumen tidak dikenal." };

export async function simpanDokumen(raw: unknown): Promise<SaveResult> {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const type = readType(r.type);
  if (!type) return UNKNOWN;
  const isNew = r.id === null || r.id === undefined;
  const res = await runStock(`${KINDS[type].menu}.${isNew ? "create" : "update"}`, async (tx, ctx) => {
    const d = await saveStockDraft(tx, ctx, type, {
      id: isNew ? null : readId(r.id),
      clientKey: readKey(r.clientKey),
      input: parseStockDraft(raw, type),
    });
    return { id: d.id, message: `Draf ${KINDS[type].noun} ${d.number} disimpan.` };
  });
  if (res.ok) revalidatePath("/persediaan", "layout");
  return res;
}

export async function postingDokumen(_prev: Result, form: FormData): Promise<Result> {
  const type = readType(form.get("type"));
  if (!type) return UNKNOWN;
  const res = await runStock(`${KINDS[type].menu}.create`, async (tx, ctx) => {
    const id = readId(form.get("id"));
    if (draftStamp(await lockStockDraft(tx, ctx, type, id)) !== form.get("seen"))
      throw new StockError("Draf ini baru saja diubah. Muat ulang halaman, lalu periksa lagi.");
    if (type === "TRANSFER") {
      const t = await postTransfer(tx, ctx, id);
      return {
        message: t.received
          ? `Transfer ${t.number} selesai.`
          : `Transfer ${t.number} dikirim dan menunggu diterima cabang tujuan.`,
      };
    }
    const d = await (type === "ITEM_IN" ? postItemIn : postItemOut)(tx, ctx, id);
    return { message: `${STOCK_DOC[type].label} ${d.number} diposting.` };
  });
  if (res.ok) refresh();
  return toResult(res);
}

export async function hapusDokumen(_prev: Result, form: FormData): Promise<Result> {
  const type = readType(form.get("type"));
  if (!type) return UNKNOWN;
  return toResult(
    await runStock(`${KINDS[type].menu}.delete`, async (tx, ctx) => {
      await deleteStockDraft(tx, ctx, type, readId(form.get("id")));
      return { message: `Draf ${KINDS[type].noun} dihapus.` };
    }),
  );
}

export async function batalDokumen(_prev: Result, form: FormData): Promise<Result> {
  const type = readType(form.get("type"));
  if (!type) return UNKNOWN;
  const res = await runStock(`${KINDS[type].menu}.delete`, async (tx, ctx) => {
    const [id, reason] = [readId(form.get("id")), readVoidReason(form.get("reason"))];
    await (type === "TRANSFER" ? voidTransfer(tx, ctx, id, reason) : voidStockDoc(tx, ctx, type, id, reason));
    return { message: `${STOCK_DOC[type].label} dibatalkan.` };
  });
  if (res.ok) refresh();
  return toResult(res);
}

/** Cabang tujuan menerima seluruh kiriman dari cabang lain. */
export async function terimaKiriman(_prev: Result, form: FormData): Promise<Result> {
  const res = await runStock("terimatransfer.update", async (tx, ctx) => {
    const t = await receiveTransfer(tx, ctx, readId(form.get("id")));
    return { message: `Kiriman ${t.number} diterima.` };
  });
  if (res.ok) refresh();
  return toResult(res);
}

/** Cabang tujuan menolak seluruh kiriman; barang kembali ke gudang asal. */
export async function tolakKiriman(_prev: Result, form: FormData): Promise<Result> {
  const res = await runStock("terimatransfer.update", async (tx, ctx) => {
    await rejectTransfer(tx, ctx, readId(form.get("id")), readVoidReason(form.get("reason")));
    return { message: "Kiriman ditolak. Barang kembali ke gudang asal." };
  });
  if (res.ok) refresh();
  return toResult(res);
}

/** Ubah dokumen terposting seperti Edit di iPOS: dibatalkan, lalu draf baru bernomor baru berisi data yang sama dibuka. */
export async function ubahDokumen(_prev: Result, form: FormData): Promise<Result> {
  const type = readType(form.get("type"));
  if (!type) return UNKNOWN;
  const { menu, noun, path } = KINDS[type];
  if (!(await apiContext(`${menu}.create`)))
    return { ok: false, message: `Mengubah ${noun} terposting butuh hak membuat ${noun} juga.` };
  const res = await runStock(`${menu}.delete`, async (tx, ctx) => {
    const d = await reviseStockDoc(tx, ctx, type, readId(form.get("id")), readVoidReason(form.get("reason")));
    return { id: d.id, message: `${STOCK_DOC[type].label} ${d.old} dibatalkan, draf ${d.number} dibuka untuk diubah.` };
  });
  if (!res.ok) return toResult(res);
  refresh();
  redirect(`${path}/${res.id}/ubah`);
}
