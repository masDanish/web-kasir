"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import { requirePermission } from "@/lib/auth";
import { PosError } from "@/lib/pos-pricing";
import { parsePosSettings, savePosSettings } from "@/lib/pos-settings";
import { prisma } from "@/lib/prisma";

export async function saveSettings(_prev: Result, form: FormData): Promise<Result> {
  const { branch } = await requirePermission("kasirset.update");
  try {
    await savePosSettings(prisma, branch.id, parsePosSettings(Object.fromEntries(form)));
  } catch (e) {
    if (e instanceof PosError) return { ok: false, message: e.message };
    throw e;
  }
  revalidatePath("/kasir/pengaturan");
  return { ok: true, message: "Pengaturan kasir tersimpan." };
}
