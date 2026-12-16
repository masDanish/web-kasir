"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import { requirePermission } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";
import { parseCostCode, saveCostCode } from "@/lib/label/cost-code";
import { LabelError } from "@/lib/label/label";

export async function simpanSandi(_prev: Result, form: FormData): Promise<Result> {
  await requirePermission("sandi.update");
  try {
    const code = parseCostCode(Array.from({ length: 10 }, (_, i) => String(form.get(`angka${i}`) ?? "")));
    await saveCostCode(prisma, code);
  } catch (e) {
    if (e instanceof LabelError) return { ok: false, message: e.message };
    throw e;
  }
  revalidatePath("/sandi");
  return { ok: true, message: "Sandi disimpan. Label yang sudah tercetak tetap memakai sandi lama." };
}
