"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Result } from "@/components/action-form";
import { requirePermission } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";

const fail = (message: string): Result => ({ ok: false, message });

function readDate(v: FormDataEntryValue | null): Date | null {
  const s = String(v ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s ? null : d;
}
const validTime = (s: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

export async function submit(_prev: Result, form: FormData): Promise<Result> {
  const intent = String(form.get("intent") ?? "");
  const id = Number(form.get("id")) || 0;

  if (intent === "save") {
    await requirePermission(id ? "promo.update" : "promo.create");

    const name = String(form.get("name") ?? "").trim();
    if (!name) return fail("Nama promo wajib diisi.");
    if (name.length > 100) return fail("Nama promo maksimal 100 karakter.");

    const startDate = readDate(form.get("startDate"));
    const endDate = readDate(form.get("endDate"));
    if (!startDate || !endDate) return fail("Tanggal mulai dan tanggal selesai wajib diisi dengan benar.");
    if (startDate > endDate) return fail("Tanggal selesai tidak boleh sebelum tanggal mulai.");

    const startTime = String(form.get("startTime") ?? "").trim();
    const endTime = String(form.get("endTime") ?? "").trim();
    if (!!startTime !== !!endTime)
      return fail("Jam mulai dan jam selesai harus diisi bersamaan, atau dikosongkan keduanya.");
    if (startTime && (!validTime(startTime) || !validTime(endTime))) return fail("Format jam harus HH:mm.");
    if (startTime && startTime >= endTime)
      return fail("Jam selesai harus setelah jam mulai (promo tidak melewati tengah malam).");

    const weekdays = [...new Set(form.getAll("weekday").map(Number))]
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= 7)
      .sort();
    const priorityText = String(form.get("priority") || "0").trim();
    if (!/^\d{1,3}$/.test(priorityText)) return fail("Prioritas harus angka 0 sampai 999.");

    const data = {
      name,
      startDate,
      endDate,
      startTime: startTime || null,
      endTime: endTime || null,
      weekdays,
      priority: Number(priorityText),
    };
    if (id) {
      if (!(await prisma.promo.findUnique({ where: { id } }))) return fail("Promo tidak ditemukan.");
      await prisma.promo.update({ where: { id }, data: { ...data, active: form.get("active") === "on" } });
    } else {
      await prisma.promo.create({ data });
    }
    revalidatePath("/promo");
    redirect("/promo?saved=1");
  }

  if (intent === "toggle") {
    await requirePermission("promo.update");
    const row = await prisma.promo.findUnique({ where: { id } });
    if (!row) return fail("Promo tidak ditemukan.");
    await prisma.promo.update({ where: { id }, data: { active: !row.active } });
    revalidatePath("/promo");
    return { ok: true, message: row.active ? "Promo dinonaktifkan." : "Promo diaktifkan." };
  }

  if (intent === "delete") {
    await requirePermission("promo.delete");
    if (!(await prisma.promo.findUnique({ where: { id } }))) return fail("Promo tidak ditemukan.");
    await prisma.$transaction([
      prisma.promoItem.deleteMany({ where: { promoId: id } }),
      prisma.promo.delete({ where: { id } }),
    ]);
    revalidatePath("/promo");
    return { ok: true, message: "Promo dan daftar itemnya dihapus." };
  }

  return fail("Perintah tidak dikenal.");
}
