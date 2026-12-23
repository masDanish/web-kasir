"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import { requirePermission } from "@/lib/core/auth";
import { detectImage, MAX_IMAGE_BYTES } from "@/lib/catalog/item-image";
import { LOGO_KEY } from "@/lib/core/appearance";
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
    address2: text("address2"),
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

  const file = form.get("logo");
  let logo: { mime: string; data: Uint8Array<ArrayBuffer> } | null = null;
  if (file instanceof File && file.size > 0) {
    if (file.size > MAX_IMAGE_BYTES) return { ok: false, message: "Ukuran logo maksimal 300 KB." };
    const bytes = new Uint8Array(await file.arrayBuffer());
    const mime = detectImage(bytes); // dikenali dari isinya, bukan dari nama berkas
    if (!mime) return { ok: false, message: "Logo harus JPEG, PNG, atau WebP." };
    logo = { mime, data: bytes };
  }

  const old = await prisma.setting.findUnique({ where: { key: "company" } });
  const activatedAt = (old?.value as { activatedAt?: string } | undefined)?.activatedAt ?? new Date().toISOString();
  const value = { ...data, activatedAt };

  await prisma.$transaction(async (tx) => {
    await tx.setting.upsert({ where: { key: "company" }, update: { value }, create: { key: "company", value } });
    if (logo) await tx.appImage.upsert({ where: { key: LOGO_KEY }, update: logo, create: { key: LOGO_KEY, ...logo } });
    else if (form.get("removeLogo") === "1") await tx.appImage.deleteMany({ where: { key: LOGO_KEY } });
  });

  revalidatePath("/perusahaan");
  return { ok: true, message: "Tersimpan." };
}
