"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import { requirePermission } from "@/lib/core/auth";
import { AUTO_KINDS, saveAutoFormat } from "@/lib/core/auto-code";
import { TYPES } from "@/lib/core/numbering";
import { prisma } from "@/lib/core/prisma";

const fail = (message: string): Result => ({ ok: false, message });

export async function saveFormat(_prev: Result, form: FormData): Promise<Result> {
  const { branch } = await requirePermission("nomor.update");

  const code = String(form.get("code"));
  const pattern = String(form.get("pattern") ?? "").trim();
  const digits = Number(form.get("digits"));
  const reset = String(form.get("resetPeriod"));

  if (!TYPES.some((t) => t[0] === code)) return fail("Jenis tidak dikenal.");
  if (!Number.isInteger(digits) || digits < 3 || digits > 10) return fail("Digit 3 sampai 10.");
  if (!["MONTHLY", "YEARLY", "NEVER"].includes(reset)) return fail("Pilihan ulang tidak valid.");
  if (!pattern.includes("[CNT]") || !pattern.includes("[DEPT]")) {
    return fail("Wajib memuat [CNT] dan [DEPT].");
  }

  // tanpa penanda periode, nomor akan kembar setelah diulang
  const both = pattern.includes("[BLNTHN]");
  const hasYear = both || pattern.includes("[THN]");
  const hasMonth = both || pattern.includes("[BLN]");
  if (reset === "MONTHLY" && !(hasYear && hasMonth)) return fail("Ulang bulanan perlu bulan dan tahun.");
  if (reset === "YEARLY" && !hasYear) return fail("Ulang tahunan perlu tahun.");

  const same = await prisma.numberFormat.findFirst({
    where: { branchId: branch.id, pattern, code: { not: code } },
  });
  if (same) return fail(`Pola sama dengan jenis ${same.code}.`);

  await prisma.numberFormat.upsert({
    where: { branchId_code: { branchId: branch.id, code } },
    update: { pattern, digits, reset },
    create: { branchId: branch.id, code, pattern, digits, reset },
  });

  revalidatePath("/nomor");
  return { ok: true, message: "Tersimpan." };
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
