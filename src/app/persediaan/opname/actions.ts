"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import { readKey, readVoidReason } from "@/lib/purchase/purchase";
import { readSerials } from "@/lib/stock/serial";
import { StockError } from "@/lib/stock/stock";
import {
  deleteStockDraft,
  lockStockDraft,
  readAccountId,
  readNote,
  readStockQty,
  voidStockDoc,
} from "@/lib/stock/stock-doc";
import {
  addOpnameItem,
  countOpnameLine,
  createOpname,
  loadOpnameItems,
  postOpname,
  quickOpname,
  removeOpnameLine,
  resetOpnameLine,
} from "@/lib/stock/stock-opname";
import type { SaveResult } from "../../pembelian/editor";
import { readId, toResult } from "../../pembelian/run";
import { runStock } from "../run";
import { countStamp } from "./types";

/** Posting dan pembatalan mengubah stok dan jurnal, jadi semua halaman dibaca ulang. */
const refreshAll = () => revalidatePath("/", "layout");
const refresh = () => revalidatePath("/persediaan/opname", "layout");
const loaded = (r: { added: number; left: number }) =>
  `${r.added} barang dimuat.${r.left > 0 ? ` ${r.left} barang tidak muat; buat lembar lain untuk sisanya.` : ""}`;

/** Buka lembar baru. fill: "kosong", "semua", atau id jenis barang yang langsung dimuat. */
export async function bukaOpname(raw: {
  clientKey: string;
  warehouseId: number;
  fill: string;
  note: string;
}): Promise<SaveResult> {
  const res = await runStock("opname.create", async (tx, ctx) => {
    const d = await createOpname(tx, ctx, {
      clientKey: readKey(raw?.clientKey),
      warehouseId: readId(raw?.warehouseId),
      note: readNote(raw?.note),
    });
    const opened = `Lembar opname ${d.number} dibuka.`;
    if (raw?.fill === "kosong") return { id: d.id, message: opened };
    const r = await loadOpnameItems(tx, ctx, d.id, raw?.fill === "semua" ? null : readId(raw?.fill));
    return { id: d.id, message: `${opened} ${loaded(r)}` };
  });
  if (res.ok) refresh();
  return res;
}

export async function muatBarang(_prev: Result, form: FormData): Promise<Result> {
  const res = await runStock("opname.create", async (tx, ctx) => {
    const fill = form.get("fill");
    return {
      message: loaded(await loadOpnameItems(tx, ctx, readId(form.get("id")), fill === "semua" ? null : readId(fill))),
    };
  });
  if (res.ok) refresh();
  return toResult(res);
}

export async function tambahBarang(id: number, itemUnitId: number): Promise<Result> {
  const res = await runStock("opname.create", async (tx, ctx) => ({
    message: `Item ${(await addOpnameItem(tx, ctx, readId(id), readId(itemUnitId))).code} ditambahkan.`,
  }));
  if (res.ok) refresh();
  return toResult(res);
}

export async function hitungBarang(
  id: number,
  lineId: number,
  qty: string,
  itemUnitId: number,
  serials: string[] = [],
): Promise<Result> {
  const res = await runStock("opname.create", async (tx, ctx) => {
    await countOpnameLine(
      tx,
      ctx,
      readId(id),
      readId(lineId),
      readStockQty(qty, "Jumlah fisik", true),
      readId(itemUnitId),
      readSerials(serials, "Barang ini"),
    );
    return { message: "Tersimpan." };
  });
  if (res.ok) refresh();
  return toResult(res);
}

/** Kosongkan hitungan, atau keluarkan barangnya dari lembar. */
export async function ubahBaris(id: number, lineId: number, what: "reset" | "remove"): Promise<Result> {
  const res = await runStock("opname.create", async (tx, ctx) => {
    await (what === "remove" ? removeOpnameLine : resetOpnameLine)(tx, ctx, readId(id), readId(lineId));
    return { message: "Tersimpan." };
  });
  if (res.ok) refresh();
  return toResult(res);
}

export async function postingOpname(_prev: Result, form: FormData): Promise<Result> {
  const res = await runStock("opname.create", async (tx, ctx) => {
    const id = readId(form.get("id"));
    const doc = await lockStockDraft(tx, ctx, "OPNAME", id);
    if (countStamp(doc.lines) !== form.get("seen"))
      throw new StockError("Hitungan di lembar ini baru saja berubah. Muat ulang halaman, lalu periksa lagi.");
    const r = await postOpname(tx, ctx, id, readAccountId(form.get("counterAccountId")));
    return { message: `Opname ${r.number} diposting. ${r.changed} barang dikoreksi.` };
  });
  if (res.ok) refreshAll();
  return toResult(res);
}

export async function hapusOpname(_prev: Result, form: FormData): Promise<Result> {
  return toResult(
    await runStock("opname.delete", async (tx, ctx) => {
      await deleteStockDraft(tx, ctx, "OPNAME", readId(form.get("id")));
      return { message: "Lembar opname dihapus." };
    }),
  );
}

export async function batalOpname(_prev: Result, form: FormData): Promise<Result> {
  const res = await runStock("opname.delete", async (tx, ctx) => {
    await voidStockDoc(tx, ctx, "OPNAME", readId(form.get("id")), readVoidReason(form.get("reason")));
    return { message: "Opname dibatalkan." };
  });
  if (res.ok) refreshAll();
  return toResult(res);
}

export type PindaiResult =
  { ok: true; message: string; diff: string; systemQty: string } | { ok: false; message: string };

/** Opname pindai: satu barang dihitung dan langsung diposting, seperti Simpan Opname di iPOS. */
export async function simpanPindai(raw: {
  clientKey: string;
  warehouseId: number;
  itemUnitId: number;
  qty: string;
  serials?: string[];
  counterAccountId: number | string | null;
}): Promise<PindaiResult> {
  const res = await runStock("opname.create", async (tx, ctx) => {
    const r = await quickOpname(tx, ctx, {
      clientKey: readKey(raw?.clientKey),
      warehouseId: readId(raw?.warehouseId),
      itemUnitId: readId(raw?.itemUnitId),
      qty: readStockQty(raw?.qty, "Jumlah fisik", true),
      serials: readSerials(raw?.serials ?? [], "Barang ini"),
      counterAccountId: readAccountId(raw?.counterAccountId),
    });
    return {
      message: `Opname ${r.number} tersimpan: ${r.code}.`,
      diff: r.diff,
      systemQty: r.systemQty,
    };
  });
  if (res.ok) refreshAll();
  return res;
}
