"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import { OPENING_DEBT, parseOpening, saveAccountOpening, voidOpeningDebt } from "@/lib/accounting/opening-balance";
import { parseOpeningDebtBatch, postOpeningDebts, voidPartyOpeningDebts } from "@/lib/accounting/opening-debt-batch";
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

/** Simpan beberapa faktur lama satu supplier atau pelanggan sekaligus (formulir per pihak seperti iPOS). */
export async function simpanFakturLamaPihak(raw: unknown): Promise<SaveResult> {
  const side = readSide(typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>).side : null);
  if (!side) return UNKNOWN;
  const res = await runFinance(
    `saldo${side}.create`,
    async (tx, ctx) => {
      const input = parseOpeningDebtBatch(raw, side);
      const made = await postOpeningDebts(tx, ctx, side, input);
      return { id: input.partyId, message: `${made.length} faktur lama tersimpan.` };
    },
    120_000,
  );
  if (res.ok) refresh();
  return res;
}

/** Hapus Detail: batalkan satu faktur lama dari formulir per pihak. */
export async function hapusDetailFakturLama(_prev: Result, form: FormData): Promise<Result> {
  const side = readSide(form.get("side"));
  if (!side) return UNKNOWN;
  const res = await runFinance(`saldo${side}.delete`, async (tx, ctx) => {
    const d = await voidOpeningDebt(tx, ctx, side, readId(form.get("id")), "Hapus Detail");
    return { message: `${OPENING_DEBT[side].label} ${d.number} dihapus (dibatalkan).` };
  });
  if (res.ok) refresh();
  return toResult(res);
}

/** Hapus per Supplier / Hapus per Pelanggan: semua faktur lama pihak itu di cabang ini dibatalkan. */
export async function hapusPerPihak(_prev: Result, form: FormData): Promise<Result> {
  const side = readSide(form.get("side"));
  if (!side) return UNKNOWN;
  const res = await runFinance(
    `saldo${side}.delete`,
    async (tx, ctx) => {
      const n = await voidPartyOpeningDebts(
        tx,
        ctx,
        side,
        readId(form.get("partyId")),
        `Hapus per ${OPENING_DEBT[side].party}`,
      );
      return { message: `${n} faktur lama dihapus (dibatalkan).` };
    },
    120_000,
  );
  if (res.ok) refresh();
  return toResult(res);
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
