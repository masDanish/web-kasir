"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import type { CashType } from "@/generated/prisma/enums";
import { parseCash, postCash, reviseCash, voidCash } from "@/lib/accounting/cash";
import { apiContext } from "@/lib/core/auth";
import { readVoidReason } from "@/lib/purchase/purchase";
import type { SaveResult } from "../pembelian/editor";
import { readId, toResult } from "../pembelian/run";
import { CASH_PAGE } from "./cash-kinds";
import { runFinance } from "./run";

const refresh = () => revalidatePath("/", "layout");
/** Jenis dari browser menentukan hak yang diperiksa, jadi hanya nilai yang dikenal yang diterima. */
const readType = (v: unknown): CashType | null =>
  typeof v === "string" && Object.hasOwn(CASH_PAGE, v) ? (v as CashType) : null;
const UNKNOWN = { ok: false as const, message: "Jenis transaksi tidak dikenal." };

export async function simpanKas(raw: unknown): Promise<SaveResult> {
  const r = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  const type = readType(r.type);
  if (!type) return UNKNOWN;
  const k = CASH_PAGE[type];
  // Edit = batalkan yang lama lalu catat yang baru, jadi perlu hak tambah dan hapus sekaligus
  const revising = r.revisedFromId !== undefined && r.revisedFromId !== null;
  if (revising && !(await apiContext(`${k.menu}.delete`)))
    return { ok: false, message: `Mengubah ${k.title.toLowerCase()} perlu hak tambah dan hapus.` };
  const res = await runFinance(`${k.menu}.create`, async (tx, ctx) => {
    const input = parseCash(raw, type);
    if (!revising) {
      const c = await postCash(tx, ctx, type, input);
      return { id: c.id, message: `${k.title} ${c.number} tersimpan.` };
    }
    const c = await reviseCash(tx, ctx, type, readId(r.revisedFromId), input);
    return { id: c.id, message: `${k.title} ${c.old} dibatalkan dan diganti ${c.number}.` };
  });
  if (res.ok) refresh();
  return res;
}

export async function batalKas(_prev: Result, form: FormData): Promise<Result> {
  const type = readType(form.get("type"));
  if (!type) return UNKNOWN;
  const res = await runFinance(`${CASH_PAGE[type].menu}.delete`, async (tx, ctx) => {
    const c = await voidCash(tx, ctx, type, readId(form.get("id")), readVoidReason(form.get("reason")));
    return { message: `${CASH_PAGE[type].title} ${c.number} dibatalkan.` };
  });
  if (res.ok) refresh();
  return toResult(res);
}
