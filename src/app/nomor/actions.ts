"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import { requirePermission } from "@/lib/core/auth";
import { AUTO_KINDS, saveAutoFormat } from "@/lib/core/auto-code";
import { PIECE_COUNT } from "@/lib/core/number-pattern";
import { defaultFormat, NumberError, saveNumberFormat } from "@/lib/core/numbering";
import { prisma } from "@/lib/core/prisma";

const fail = (message: string): Result => ({ ok: false, message });

export async function saveFormat(_prev: Result, form: FormData): Promise<Result> {
  const { branch } = await requirePermission("nomor.update");
  const pieces = form.getAll("piece").map(String);
  if (pieces.length !== PIECE_COUNT) return fail("Formulir tidak lengkap. Muat ulang halaman.");
  // tidak disentuh = dibiarkan, karena transaksi lain bisa memakai nomor selama formulir terbuka
  const typed = String(form.get("lastNo") ?? "").trim();
  const lastNo = typed === String(form.get("seenLastNo")) ? null : /^\d{1,9}$/.test(typed) ? Number(typed) : NaN;
  const format = {
    pattern: pieces.join("").trim(),
    digits: Number(form.get("digits")),
    reset: String(form.get("resetPeriod")),
  };
  try {
    await prisma.$transaction((tx) => saveNumberFormat(tx, branch, String(form.get("code")), format, lastNo));
  } catch (e) {
    if (e instanceof NumberError) return fail(e.message);
    throw e;
  }
  revalidatePath("/nomor");
  return { ok: true, message: "Tersimpan." };
}

/** Reset No Terakhir: hitungan yang sedang berjalan kembali ke 0. Ditolak bila nomornya sudah dipakai dokumen. */
export async function resetLastNo(_prev: Result, form: FormData): Promise<Result> {
  const { branch } = await requirePermission("nomor.update");
  const code = String(form.get("code"));
  try {
    await prisma.$transaction(async (tx) => {
      const saved = await tx.numberFormat.findUnique({ where: { branchId_code: { branchId: branch.id, code } } });
      await saveNumberFormat(tx, branch, code, saved ?? defaultFormat(code), 0);
    });
  } catch (e) {
    if (e instanceof NumberError) return fail(e.message);
    throw e;
  }
  revalidatePath("/nomor");
  return { ok: true, message: "No Terakhir kembali ke 0." };
}

/** Format kode otomatis supplier, pelanggan, dan sales. Berlaku untuk semua cabang. */
export async function saveMasterFormat(_prev: Result, form: FormData): Promise<Result> {
  await requirePermission("nomor.update");
  const kind = AUTO_KINDS.find((k) => k === form.get("kind"));
  if (!kind) return fail("Jenis tidak dikenal.");
  const whole = (name: string) => {
    const v = String(form.get(name) ?? "").trim();
    return /^\d{1,9}$/.test(v) ? Number(v) : NaN;
  };
  const format = {
    pattern: String(form.get("pattern") ?? "").trim(),
    digits: whole("digits"),
    lastNo: whole("lastNo"),
  };
  const bad = await prisma.$transaction((tx) => saveAutoFormat(tx, kind, format));
  if (bad) return fail(bad);
  revalidatePath("/nomor");
  return { ok: true, message: "Tersimpan." };
}
