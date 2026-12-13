"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import type { CashType } from "@/generated/prisma/enums";
import { parseCash, postCash, voidCash } from "@/lib/accounting/cash";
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
  const type = readType(typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>).type : null);
  if (!type) return UNKNOWN;
  const res = await runFinance(`${CASH_PAGE[type].menu}.create`, async (tx, ctx) => {
    const c = await postCash(tx, ctx, type, parseCash(raw, type));
    return { id: c.id, message: `${CASH_PAGE[type].title} ${c.number} tersimpan.` };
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
