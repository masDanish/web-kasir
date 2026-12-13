"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import {
  OPENING_DEBT,
  parseOpening,
  parseOpeningDebt,
  postOpeningDebt,
  saveAccountOpening,
  voidOpeningDebt,
} from "@/lib/accounting/opening-balance";
import { readVoidReason } from "@/lib/purchase/purchase";
import type { Side } from "@/lib/accounting/settlement";
import { runFinance } from "../keuangan/run";
import type { SaveResult } from "../pembelian/editor";
import { readId, toResult } from "../pembelian/run";

const refresh = () => revalidatePath("/", "layout");
const readSide = (v: unknown): Side | null => (v === "hutang" || v === "piutang" ? v : null);
const UNKNOWN = { ok: false as const, message: "Jenis saldo awal tidak dikenal." };

export async function simpanSaldoPerkiraan(raw: unknown): Promise<SaveResult> {
  const res = await runFinance("saldoakun.create", async (tx, ctx) => {
    const r = await saveAccountOpening(tx, ctx, parseOpening(raw));
    return {
      id: r.journalId ?? 0,
      message: r.journalId ? "Saldo awal perkiraan tersimpan." : "Saldo awal perkiraan dikosongkan.",
    };
  });
  if (res.ok) refresh();
  return res;
}

export async function simpanFakturLama(raw: unknown): Promise<SaveResult> {
  const side = readSide(typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>).side : null);
  if (!side) return UNKNOWN;
  const res = await runFinance(`saldo${side}.create`, async (tx, ctx) => {
    const d = await postOpeningDebt(tx, ctx, side, parseOpeningDebt(raw, side));
    return { id: d.id, message: `${OPENING_DEBT[side].label} ${d.number} tersimpan.` };
  });
  if (res.ok) refresh();
  return res;
}

export async function batalFakturLama(_prev: Result, form: FormData): Promise<Result> {
  const side = readSide(form.get("side"));
  if (!side) return UNKNOWN;
  const res = await runFinance(`saldo${side}.delete`, async (tx, ctx) => {
    const d = await voidOpeningDebt(tx, ctx, side, readId(form.get("id")), readVoidReason(form.get("reason")));
    return { message: `${OPENING_DEBT[side].label} ${d.number} dibatalkan.` };
  });
  if (res.ok) refresh();
  return toResult(res);
}
