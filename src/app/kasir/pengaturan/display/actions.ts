"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import { requirePermission } from "@/lib/core/auth";
import { deleteDisplayType, parseDisplayType, saveDisplayType } from "@/lib/pos/display-types";
import { PosError } from "@/lib/pos/pos-pricing";
import { prisma } from "@/lib/core/prisma";

export async function submitDisplay(_prev: Result, form: FormData): Promise<Result> {
  const id = String(form.get("id") ?? "");
  const remove = form.get("intent") === "delete";
  await requirePermission(remove ? "kasirset.delete" : id ? "kasirset.update" : "kasirset.create");
  try {
    if (remove) await prisma.$transaction((tx) => deleteDisplayType(tx, id));
    else {
      const data = parseDisplayType(Object.fromEntries(form));
      await prisma.$transaction((tx) => saveDisplayType(tx, id || null, data));
    }
  } catch (e) {
    if (e instanceof PosError) return { ok: false, message: e.message };
    throw e;
  }
  revalidatePath("/kasir/pengaturan", "layout");
  return { ok: true, message: remove ? "Tipe layar dihapus." : "Tipe layar tersimpan." };
}
