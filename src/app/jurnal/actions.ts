"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import { deleteManual, parseManual, postManual, reviseManual } from "@/lib/accounting/manual-journal";
import { apiContext } from "@/lib/core/auth";
import { runFinance } from "../keuangan/run";
import type { SaveResult } from "../pembelian/editor";
import { readId, toResult } from "../pembelian/run";

const refresh = () => revalidatePath("/", "layout");

export async function simpanJurnal(raw: unknown): Promise<SaveResult> {
  const r = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  // Edit = jurnal lama dibalik lalu jurnal baru dicatat, jadi perlu hak tambah dan hapus sekaligus
  const revising = r.revisedFromId !== undefined && r.revisedFromId !== null;
  if (revising && !(await apiContext("jurnal.delete")))
    return { ok: false, message: "Mengubah jurnal perlu hak tambah dan hapus." };
  const res = await runFinance("jurnal.create", async (tx, ctx) => {
    const input = parseManual(raw);
    if (!revising) {
      const j = await postManual(tx, ctx, input);
      return { id: j.id, message: `Jurnal ${j.number} tersimpan.` };
    }
    const j = await reviseManual(tx, ctx, readId(r.revisedFromId), input);
    return { id: j.id, message: `Jurnal ${j.old} dibalik dan diganti ${j.number}.` };
  });
  if (res.ok) refresh();
  return res;
}

/** Hapus = jurnal pembalik; hanya untuk jurnal manual, jurnal dokumen dibatalkan lewat dokumennya. */
export async function balikJurnal(_prev: Result, form: FormData): Promise<Result> {
  const res = await runFinance("jurnal.delete", async (tx, ctx) => {
    const r = await deleteManual(tx, ctx, readId(form.get("id")));
    return { message: r.created ? `Jurnal dihapus dengan jurnal pembalik ${r.number}.` : "Jurnal sudah dihapus." };
  });
  if (res.ok) refresh();
  return toResult(res);
}
