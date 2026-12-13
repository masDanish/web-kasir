"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Result } from "@/components/action-form";
import { requirePermission } from "@/lib/core/auth";
import { checkDiscount } from "@/lib/catalog/discount";
import { idOrNull } from "@/lib/catalog/item";
import { prisma } from "@/lib/core/prisma";

const fail = (message: string): Result => ({ ok: false, message });

export async function submit(_prev: Result, form: FormData): Promise<Result> {
  const intent = String(form.get("intent") ?? "");
  const promoId = idOrNull(form.get("promoId"));
  await requirePermission("promo.update");
  if (!promoId) return fail("Promo tidak valid.");
  if (!(await prisma.promo.findUnique({ where: { id: promoId } }))) return fail("Promo tidak ditemukan.");
  const back = `/promo/${promoId}/item`;

  if (intent === "save") {
    const code = String(form.get("itemCode") ?? "").trim();
    const unitName = String(form.get("unitName") ?? "").trim();
    const discount = String(form.get("discount") ?? "").replace(/\s+/g, "");
    if (!code) return fail("Kode item atau barcode wajib diisi.");
    if (!discount) return fail("Diskon wajib diisi, contoh 10+5.");
    const bad = checkDiscount(discount);
    if (bad) return fail(bad);

    // cari lewat kode item; bila tidak ada, lewat barcode (barcode satuan ikut menentukan satuan)
    let item = await prisma.item.findFirst({ where: { code: { equals: code, mode: "insensitive" } } });
    let itemUnitId: number | null = null;
    if (!item) {
      const byBarcode = await prisma.itemUnit.findFirst({ where: { barcode: code }, include: { item: true } });
      if (byBarcode) {
        item = byBarcode.item;
        itemUnitId = byBarcode.id;
      }
    }
    if (!item) return fail(`Item "${code}" tidak ditemukan.`);
    if (!item.active) return fail("Item nonaktif tidak bisa dimasukkan ke promo.");

    if (unitName) {
      const unitRow = await prisma.itemUnit.findFirst({
        where: { itemId: item.id, unit: { name: { equals: unitName, mode: "insensitive" } } },
      });
      if (!unitRow) return fail(`Item ${item.code} tidak punya satuan "${unitName}".`);
      itemUnitId = unitRow.id;
    }

    const dup = await prisma.promoItem.findFirst({ where: { promoId, itemId: item.id, itemUnitId } });
    if (dup) return fail("Item dan satuan ini sudah ada pada promo. Hapus dulu untuk mengganti diskonnya.");
    await prisma.promoItem.create({ data: { promoId, itemId: item.id, itemUnitId, discount } });
    revalidatePath(back);
    redirect(`${back}?saved=1`);
  }

  if (intent === "delete") {
    const id = Number(form.get("id")) || 0;
    const row = await prisma.promoItem.findFirst({ where: { id, promoId } });
    if (!row) return fail("Baris item tidak ditemukan.");
    await prisma.promoItem.delete({ where: { id } });
    revalidatePath(back);
    return { ok: true, message: "Item dikeluarkan dari promo." };
  }

  return fail("Perintah tidak dikenal.");
}
