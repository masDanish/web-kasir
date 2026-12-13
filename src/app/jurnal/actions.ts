"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import { FinanceError } from "@/lib/accounting/finance";
import { reverseJournalById } from "@/lib/accounting/journal";
import { parseManual, postManual } from "@/lib/accounting/manual-journal";
import { runFinance } from "../keuangan/run";
import type { SaveResult } from "../pembelian/editor";
import { readId, toResult } from "../pembelian/run";

const refresh = () => revalidatePath("/", "layout");

export async function simpanJurnal(raw: unknown): Promise<SaveResult> {
  const res = await runFinance("jurnal.create", async (tx, ctx) => {
    const j = await postManual(tx, ctx, parseManual(raw));
    return { id: j.id, message: `Jurnal ${j.number} tersimpan.` };
  });
  if (res.ok) refresh();
  return res;
}

/** Jurnal pembalik hanya untuk jurnal manual; jurnal dokumen dibatalkan lewat dokumennya. */
export async function balikJurnal(_prev: Result, form: FormData): Promise<Result> {
  const res = await runFinance("jurnal.delete", async (tx, ctx) => {
    const id = readId(form.get("id"));
    const j = await tx.journal.findFirst({ where: { id, branchId: ctx.branch.id }, select: { refType: true } });
    if (!j) throw new FinanceError("Jurnal tidak ditemukan.");
    if (j.refType !== "MANUAL")
      throw new FinanceError("Jurnal dari dokumen tidak dibalik di sini; batalkan dokumen asalnya.");
    const r = await reverseJournalById(tx, { branch: ctx.branch, id, date: new Date() });
    if (r.created) await tx.journal.update({ where: { id: r.journal!.id }, data: { userId: ctx.userId } });
    return { message: `Jurnal pembalik ${r.journal!.number} dibuat.` };
  });
  if (res.ok) refresh();
  return toResult(res);
}
