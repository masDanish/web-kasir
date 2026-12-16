"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import { readVoidReason } from "@/lib/purchase/purchase";
import { clearGiro, parseSettlement, postSettlement, voidSettlement, type Side } from "@/lib/accounting/settlement";
import type { SaveResult } from "../pembelian/editor";
import { readId, toResult } from "../pembelian/run";
import { runFinance } from "./run";
import { SETTLE } from "./sides";

/** Keuangan mengubah sisa tagihan, kas, dan jurnal, jadi semua halaman dibaca ulang. */
const refresh = () => revalidatePath("/", "layout");
/** Jenis dari browser menentukan hak yang diperiksa, jadi hanya nilai yang dikenal yang diterima. */
const readSide = (v: unknown): Side | null => (v === "hutang" || v === "piutang" ? v : null);
const sideOf = (raw: unknown) =>
  readSide(typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>).side : null);
const UNKNOWN = { ok: false as const, message: "Jenis transaksi tidak dikenal." };

export async function simpanPelunasan(raw: unknown): Promise<SaveResult> {
  const side = sideOf(raw);
  if (!side) return UNKNOWN;
  const res = await runFinance(`${SETTLE[side].menu}.create`, async (tx, ctx) => {
    const p = await postSettlement(tx, ctx, side, parseSettlement(raw, side));
    return { id: p.id, message: `${SETTLE[side].title} ${p.number} tersimpan.` };
  });
  if (res.ok) refresh();
  return res;
}

export async function batalPelunasan(_prev: Result, form: FormData): Promise<Result> {
  const side = readSide(form.get("side"));
  if (!side) return UNKNOWN;
  const res = await runFinance(`${SETTLE[side].menu}.delete`, async (tx, ctx) => {
    const p = await voidSettlement(tx, ctx, side, readId(form.get("id")), readVoidReason(form.get("reason")));
    return { message: `${SETTLE[side].title} ${p.number} dibatalkan.` };
  });
  if (res.ok) refresh();
  return toResult(res);
}

export async function cairkanGiro(_prev: Result, form: FormData): Promise<Result> {
  const side = readSide(form.get("side"));
  if (!side) return UNKNOWN;
  const res = await runFinance(`${SETTLE[side].menu}.update`, async (tx, ctx) => {
    const p = await clearGiro(tx, ctx, side, readId(form.get("id")), String(form.get("date") ?? ""));
    return { message: `BG/Cek ${p.number} ditandai cair dan dijurnal.` };
  });
  if (res.ok) refresh();
  return toResult(res);
}
