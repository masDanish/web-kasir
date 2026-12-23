"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import { requirePermission } from "@/lib/core/auth";
import { PosError } from "@/lib/pos/pos-pricing";
import { detectImage, MAX_IMAGE_BYTES } from "@/lib/catalog/item-image";
import { parsePosSettings, receiptLogoKey, savePosSettings } from "@/lib/pos/pos-settings";
import { prisma } from "@/lib/core/prisma";

export async function saveSettings(_prev: Result, form: FormData): Promise<Result> {
  const { branch } = await requirePermission("kasirset.update");
  try {
    const settings = parsePosSettings(Object.fromEntries(form));
    const file = form.get("logoFile");
    let image: { mime: string; data: Uint8Array<ArrayBuffer> } | null = null;
    if (file instanceof File && file.size > 0) {
      if (file.size > MAX_IMAGE_BYTES) throw new PosError("Ukuran logo maksimal 300 KB.");
      const data = new Uint8Array(await file.arrayBuffer());
      const mime = detectImage(data); // dikenali dari isinya, bukan dari nama berkas
      if (!mime) throw new PosError("Logo harus JPEG, PNG, atau WebP.");
      image = { mime, data };
    }
    const key = receiptLogoKey(branch.id);
    await prisma.$transaction(async (tx) => {
      if (settings.logo && !image && !(await tx.appImage.count({ where: { key } })))
        throw new PosError("Pilih gambar logonya dulu, atau matikan Cetak logo di struk.");
      await savePosSettings(tx, branch.id, settings);
      if (image) await tx.appImage.upsert({ where: { key }, update: image, create: { key, ...image } });
    });
  } catch (e) {
    if (e instanceof PosError) return { ok: false, message: e.message };
    throw e;
  }
  revalidatePath("/kasir/pengaturan");
  return { ok: true, message: "Pengaturan kasir tersimpan." };
}
