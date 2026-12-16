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

  const days = ["dueDaysPurchase", "dueDaysSale"].map((k) => String(form.get(k) || "0").trim());
  if (days.some((d) => !/^\d{1,4}$/.test(d) || Number(d) > 3650))
    return { ok: false, message: "Jatuh tempo bawaan 0 sampai 3650 hari." };

  const value = { appName, pageSize, dueDaysPurchase: Number(days[0]), dueDaysSale: Number(days[1]) };
  await prisma.setting.upsert({ where: { key: "umum" }, update: { value }, create: { key: "umum", value } });
  revalidatePath("/", "layout");
  return { ok: true, message: "Tersimpan." };
}
