"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import { requirePermission } from "@/lib/core/auth";
import { startOfLocalDay } from "@/lib/core/dates";
import { prisma } from "@/lib/core/prisma";

export async function saveCompany(_prev: Result, form: FormData): Promise<Result> {
  await requirePermission("perusahaan.update");

  const text = (key: string) =>
    String(form.get(key) ?? "")
      .trim()
      .slice(0, 200);
  const data = {
    name: text("name"),
    address: text("address"),
    phone: text("phone"),
    taxNumber: text("taxNumber"),
    fax: text("fax"),
    nitku: text("nitku").replace(/\D/g, ""),
    pkpDate: text("pkpDate"),
  };
  if (!data.name || !data.address) {
    return { ok: false, message: "Nama dan alamat wajib diisi." };
  }
  if (data.nitku && data.nitku.length !== 22) return { ok: false, message: "NITKU harus 22 angka." };
  if (data.pkpDate && !startOfLocalDay(data.pkpDate, "UTC")) return { ok: false, message: "Tanggal PKP tidak valid." };

  const old = await prisma.setting.findUnique({ where: { key: "company" } });
  const activatedAt = (old?.value as { activatedAt?: string } | undefined)?.activatedAt ?? new Date().toISOString();
  const value = { ...data, activatedAt };

  await prisma.setting.upsert({
    where: { key: "company" },
    update: { value },
    create: { key: "company", value },
  });

  revalidatePath("/perusahaan");
  return { ok: true, message: "Tersimpan." };
}
