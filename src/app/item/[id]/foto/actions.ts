"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import { requirePermission } from "@/lib/core/auth";
import { idOrNull } from "@/lib/catalog/item";
import { detectImage, MAX_IMAGE_BYTES } from "@/lib/catalog/item-image";
import { prisma } from "@/lib/core/prisma";

const fail = (message: string): Result => ({ ok: false, message });

export async function submit(_prev: Result, form: FormData): Promise<Result> {
  const intent = String(form.get("intent") ?? "");
  const itemId = idOrNull(form.get("itemId"));
  await requirePermission("item.update");
  if (!itemId) return fail("Item tidak valid.");
  if (!(await prisma.item.findUnique({ where: { id: itemId } }))) return fail("Item tidak ditemukan.");
  const back = `/item/${itemId}/foto`;

  if (intent === "upload") {
    const file = form.get("image");
    if (!(file instanceof File) || file.size === 0) return fail("Pilih file gambar dulu.");
    if (file.size > MAX_IMAGE_BYTES) {
      return fail(
        `Ukuran gambar maksimal 300 KB (file Anda ${Math.ceil(file.size / 1024)} KB). Perkecil gambarnya lalu coba lagi.`,
      );
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const mime = detectImage(bytes);
    if (!mime) return fail("Format gambar harus JPEG, PNG, atau WebP.");

    await prisma.itemImage.upsert({
      where: { itemId },
      create: { itemId, mime, data: bytes },
      update: { mime, data: bytes },
    });
    revalidatePath(back);
    revalidatePath("/item");
    return { ok: true, message: "Gambar disimpan." };
  }

  if (intent === "delete") {
    await prisma.itemImage.deleteMany({ where: { itemId } });
    revalidatePath(back);
    revalidatePath("/item");
    return { ok: true, message: "Gambar dihapus." };
  }

  return fail("Perintah tidak dikenal.");
}
