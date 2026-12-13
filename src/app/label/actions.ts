"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import { apiContext } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";
import { LabelError, parseLabelSize } from "@/lib/label/label";
import { toRow } from "@/lib/label/label-items";
import type { SaveResult } from "../pembelian/editor";

const DENIED = { ok: false as const, message: "Sesi berakhir atau Anda tidak berhak. Muat ulang halaman." };
const readId = (v: unknown) => {
  const id = Number(v);
  return Number.isInteger(id) && id > 0 && id <= 2147483647 ? id : null;
};
const errCode = (e: unknown) => (e as { code?: string }).code;

export async function simpanUkuran(raw: unknown): Promise<SaveResult> {
  const rawId = (typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>).id : null) ?? null;
  if (!(await apiContext(rawId === null ? "label.create" : "label.update"))) return DENIED;
  try {
    const size = parseLabelSize(raw);
    const data = toRow(size);
    const id = readId(rawId);
    if (rawId !== null && id === null) return { ok: false, message: "Ukuran label tidak valid." };
    const row = await (id === null
      ? prisma.labelTemplate.create({ data, select: { id: true } })
      : prisma.labelTemplate.update({ where: { id }, data, select: { id: true } }));
    revalidatePath("/label", "layout");
    return { ok: true, id: row.id, message: `Ukuran label ${size.name} tersimpan.` };
  } catch (e) {
    if (e instanceof LabelError) return { ok: false, message: e.message };
    if (errCode(e) === "P2002") return { ok: false, message: "Nama ukuran itu sudah dipakai." };
    if (errCode(e) === "P2025") return { ok: false, message: "Ukuran label ini sudah dihapus." };
    throw e;
  }
}

export async function hapusUkuran(_prev: Result, form: FormData): Promise<Result> {
  if (!(await apiContext("label.delete"))) return DENIED;
  const id = readId(form.get("id"));
  if (id === null) return { ok: false, message: "Ukuran label tidak valid." };
  await prisma.labelTemplate.deleteMany({ where: { id } });
  revalidatePath("/label", "layout");
  return { ok: true, message: "Ukuran label dihapus." };
}
