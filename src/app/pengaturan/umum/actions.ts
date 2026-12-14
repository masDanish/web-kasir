"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import { PAGE_SIZES } from "@/lib/core/app-settings";
import { requirePermission } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";

export async function saveGeneral(_prev: Result, form: FormData): Promise<Result> {
  await requirePermission("umum.update");
  const appName = String(form.get("appName") ?? "").trim();
  const pageSize = Number(form.get("pageSize"));
  if (!appName) return { ok: false, message: "Nama aplikasi wajib diisi." };
  if (appName.length > 30) return { ok: false, message: "Nama aplikasi maksimal 30 karakter." };
  if (!PAGE_SIZES.includes(pageSize)) return { ok: false, message: "Jumlah baris per halaman tidak valid." };

  const value = { appName, pageSize };
  await prisma.setting.upsert({ where: { key: "umum" }, update: { value }, create: { key: "umum", value } });
  revalidatePath("/", "layout");
  return { ok: true, message: "Tersimpan." };
}
