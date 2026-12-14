"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import { detectImage } from "@/lib/catalog/item-image";
import { ACCENTS, BACKGROUND_KEY, BACKGROUNDS, MAX_BACKGROUND_BYTES, THEMES, VEILS } from "@/lib/core/appearance";
import { requirePermission } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";

const fail = (message: string): Result => ({ ok: false, message });

export async function saveAppearance(_prev: Result, form: FormData): Promise<Result> {
  await requirePermission("tampilan.update");
  const text = (k: string) => String(form.get(k) ?? "");
  const value = {
    accent: text("accent"),
    theme: text("theme"),
    background: text("background"),
    veil: Number(text("veil")),
  };
  if (!Object.hasOwn(ACCENTS, value.accent)) return fail("Pilih warna tema.");
  if (!Object.hasOwn(THEMES, value.theme)) return fail("Pilih mode bawaan.");
  if (!Object.hasOwn(BACKGROUNDS, value.background)) return fail("Pilih background.");
  if (!Object.hasOwn(VEILS, String(value.veil))) return fail("Pilih tebal lapisan.");

  const file = form.get("image");
  let image: { mime: string; data: Uint8Array<ArrayBuffer> } | null = null;
  if (value.background === "gambar" && file instanceof File && file.size > 0) {
    if (file.size > MAX_BACKGROUND_BYTES) return fail("Ukuran gambar maksimal 800 KB.");
    const data = new Uint8Array(await file.arrayBuffer());
    const mime = detectImage(data); // dikenali dari isinya, bukan dari nama berkas
    if (!mime) return fail("Format gambar harus JPEG, PNG, atau WebP.");
    image = { mime, data };
  }

  const ada = await prisma.appImage.count({ where: { key: BACKGROUND_KEY } });
  if (value.background === "gambar" && !image && !ada) return fail("Pilih berkas gambarnya dulu.");
  const setting = prisma.setting.upsert({
    where: { key: "tampilan" },
    update: { value },
    create: { key: "tampilan", value },
  });
  if (image) {
    const save = prisma.appImage.upsert({
      where: { key: BACKGROUND_KEY },
      update: image,
      create: { key: BACKGROUND_KEY, ...image },
    });
    await prisma.$transaction([setting, save]);
  } else await setting;
  revalidatePath("/", "layout");
  return { ok: true, message: "Tampilan disimpan." };
}
