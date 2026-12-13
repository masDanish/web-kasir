"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Result } from "@/components/action-form";
import { Prisma } from "@/generated/prisma/client";
import { requirePermission } from "@/lib/core/auth";
import { checkDiscount } from "@/lib/catalog/discount";
import { idOrNull } from "@/lib/catalog/item";
import { prisma } from "@/lib/core/prisma";

const fail = (message: string): Result => ({ ok: false, message });
const errCode = (e: unknown) => (e as { code?: string }).code;
const D = Prisma.Decimal;
const clean = (v: FormDataEntryValue | null) => String(v ?? "").replace(/\s+/g, "");

export async function submit(_prev: Result, form: FormData): Promise<Result> {
  const intent = String(form.get("intent") ?? "");
  const id = Number(form.get("id")) || 0; // id baris diskon grup
  const itemId = idOrNull(form.get("itemId"));
  await requirePermission("item.update");
  if (!itemId) return fail("Item tidak valid.");
  const item = await prisma.item.findUnique({ where: { id: itemId } });
  if (!item) return fail("Item tidak ditemukan.");
  const back = `/item/${itemId}/diskon`;

  // diskon bawaan item
  if (intent === "item") {
    const discount = clean(form.get("discount"));
    const bad = checkDiscount(discount);
    if (bad) return fail(bad);
    await prisma.item.update({ where: { id: itemId }, data: { discount: discount || null } });
    revalidatePath(back);
    return { ok: true, message: "Diskon item disimpan." };
  }

  if (intent === "save") {
    const existing = id ? await prisma.groupDiscount.findFirst({ where: { id, itemId } }) : null;
    if (id && !existing) return fail("Diskon grup tidak ditemukan.");

    const discount = clean(form.get("discount"));
    if (!discount) return fail("Diskon wajib diisi, contoh 10+5+2.");
    const bad = checkDiscount(discount);
    if (bad) return fail(bad);

    const minQty = String(form.get("minQty") || "1").trim();
    if (!/^\d{1,10}(\.\d{1,4})?$/.test(minQty) || new D(minQty).lte(0))
      return fail("Mulai jumlah harus angka lebih dari 0.");

    const groupId = existing ? existing.groupId : idOrNull(form.get("groupId"));
    if (!groupId) return fail("Grup pelanggan wajib dipilih.");
    if (!existing) {
      const group = await prisma.customerGroup.findUnique({ where: { id: groupId } });
      if (!group || !group.active) return fail("Grup pelanggan tidak ditemukan atau nonaktif.");
    }

    const dup = await prisma.groupDiscount.findFirst({ where: { itemId, groupId, minQty, id: { not: id } } });
    if (dup) return fail("Sudah ada diskon untuk grup dan jumlah ini.");
    try {
      if (existing) await prisma.groupDiscount.update({ where: { id }, data: { minQty, discount } });
      else await prisma.groupDiscount.create({ data: { itemId, groupId, minQty, discount } });
    } catch (e) {
      if (errCode(e) === "P2002") return fail("Sudah ada diskon untuk grup dan jumlah ini.");
      throw e;
    }
    revalidatePath(back);
    redirect(`${back}?saved=1`);
  }

  if (intent === "delete") {
    const row = await prisma.groupDiscount.findFirst({ where: { id, itemId } });
    if (!row) return fail("Diskon grup tidak ditemukan.");
    await prisma.groupDiscount.delete({ where: { id } });
    revalidatePath(back);
    return { ok: true, message: "Diskon grup dihapus." };
  }

  return fail("Perintah tidak dikenal.");
}
