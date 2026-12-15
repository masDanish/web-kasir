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
    const target = String(form.get("target") ?? "item");
    const kind = String(form.get("kind") ?? "persen");

    // potongan: persen bertingkat atau Rp per satuan yang dijual, tidak keduanya
    let discount: string | null = null;
    let discountAmount: string | null = null;
    if (kind === "nominal") {
      const raw = String(form.get("amount") ?? "").trim();
      if (!/^\d{1,13}(\.\d{1,2})?$/.test(raw) || Number(raw) <= 0)
        return fail("Potongan per satuan harus angka lebih dari 0, maksimal 2 desimal, tanpa titik ribuan.");
      discountAmount = raw;
    } else if (kind === "persen") {
      discount = String(form.get("discount") ?? "").replace(/\s+/g, "");
      if (!discount) return fail("Diskon wajib diisi, contoh 10+5.");
      const bad = checkDiscount(discount);
      if (bad) return fail(bad);
    } else return fail("Jenis potongan tidak dikenal.");

    let where: { itemId?: number; itemUnitId?: number | null; categoryId?: number; brandId?: number };
    if (target === "jenis") {
      const id = idOrNull(form.get("categoryId"));
      const row = id ? await prisma.category.findUnique({ where: { id } }) : null;
      if (!row) return fail("Pilih jenis.");
      if (!row.active) return fail(`Jenis ${row.name} nonaktif.`);
      where = { categoryId: row.id };
    } else if (target === "merek") {
      const id = idOrNull(form.get("brandId"));
      const row = id ? await prisma.brand.findUnique({ where: { id } }) : null;
      if (!row) return fail("Pilih merek.");
      if (!row.active) return fail(`Merek ${row.name} nonaktif.`);
      where = { brandId: row.id };
    } else if (target === "item") {
      const code = String(form.get("itemCode") ?? "").trim();
      const unitName = String(form.get("unitName") ?? "").trim();
      if (!code) return fail("Kode item atau barcode wajib diisi.");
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
      where = { itemId: item.id, itemUnitId };
    } else return fail("Sasaran promo tidak dikenal.");

    if (await prisma.promoItem.findFirst({ where: { promoId, ...where } }))
      return fail("Sasaran ini sudah ada pada promo. Keluarkan dulu untuk mengganti potongannya.");
    await prisma.promoItem.create({ data: { promoId, ...where, discount, discountAmount } });
    revalidatePath(back);
    redirect(`${back}?saved=1`);
  }

  if (intent === "delete") {
    const id = Number(form.get("id")) || 0;
    const row = await prisma.promoItem.findFirst({ where: { id, promoId } });
    if (!row) return fail("Baris promo tidak ditemukan.");
    await prisma.promoItem.delete({ where: { id } });
    revalidatePath(back);
    return { ok: true, message: "Baris dikeluarkan dari promo." };
  }

  return fail("Perintah tidak dikenal.");
}
