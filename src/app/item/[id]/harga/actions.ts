"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Result } from "@/components/action-form";
import { Prisma } from "@/generated/prisma/client";
import { requirePermission } from "@/lib/core/auth";
import { baseUnitOf, idOrNull } from "@/lib/catalog/item";
import { fitsMode, MAX_LEVEL, MODES, type Mode } from "@/lib/catalog/item-price";
import { prisma } from "@/lib/core/prisma";

const fail = (message: string): Result => ({ ok: false, message });
const errCode = (e: unknown) => (e as { code?: string }).code;
const D = Prisma.Decimal;

export async function submit(_prev: Result, form: FormData): Promise<Result> {
  const intent = String(form.get("intent") ?? "");
  const id = Number(form.get("id")) || 0; // id baris harga
  const itemId = idOrNull(form.get("itemId"));
  await requirePermission("item.update");
  if (!itemId) return fail("Item tidak valid.");
  const item = await prisma.item.findUnique({
    where: { id: itemId },
    include: { units: { include: { prices: true } } },
  });
  if (!item) return fail("Item tidak ditemukan.");
  const base = baseUnitOf(item.units);
  const back = `/item/${itemId}/harga`;
  const mode = item.priceMode as Mode;

  if (intent === "mode") {
    const next = String(form.get("priceMode") ?? "") as Mode;
    if (!MODES.includes(next)) return fail("Mode harga tidak valid.");
    const bad = item.units.flatMap((u) => u.prices.filter((p) => !fitsMode(next, p, base?.id === u.id)));
    if (bad.length > 0) {
      return fail(
        `Mode tidak bisa diganti: ${bad.length} baris harga tidak cocok dengan mode baru. Hapus atau sesuaikan baris itu dulu.`,
      );
    }
    await prisma.item.update({ where: { id: itemId }, data: { priceMode: next } });
    revalidatePath(back);
    return { ok: true, message: "Mode harga disimpan." };
  }

  if (intent === "save") {
    const existing = id ? (item.units.flatMap((u) => u.prices).find((p) => p.id === id) ?? null) : null;
    if (id && !existing) return fail("Baris harga tidak ditemukan.");
    const unitRowId = existing ? existing.itemUnitId : idOrNull(form.get("itemUnitId"));
    const unit = item.units.find((u) => u.id === unitRowId);
    if (!unit) return fail("Satuan item tidak ditemukan.");
    if (mode === "SINGLE" && base?.id !== unit.id) {
      return fail("Mode satu harga: isi harga satuan dasar saja. Satuan lain mengikuti konversi.");
    }

    // level dan jumlah minimum hanya berarti pada mode masing-masing
    let level = 1;
    if (mode === "BY_LEVEL") {
      level = Number(form.get("level"));
      if (!Number.isInteger(level) || level < 1 || level > MAX_LEVEL) return fail(`Level harga 1 sampai ${MAX_LEVEL}.`);
    }
    let minQty = "1";
    if (mode === "BY_QUANTITY") {
      minQty = String(form.get("minQty") ?? "").trim();
      if (!/^\d{1,10}(\.\d{1,4})?$/.test(minQty) || new D(minQty).lte(0))
        return fail("Mulai jumlah harus angka lebih dari 0.");
    }

    const priceText = String(form.get("price") ?? "").trim();
    const markupText = String(form.get("markupPercent") ?? "").trim();
    if (priceText && !/^\d{1,16}(\.\d{1,2})?$/.test(priceText))
      return fail("Harga harus angka 0 atau lebih (maks. 2 desimal).");
    if (markupText && !/^\d{1,5}(\.\d{1,2})?$/.test(markupText))
      return fail("Markup harus angka 0 atau lebih (maks. 2 desimal).");
    if (!priceText && !markupText) return fail("Isi harga, atau isi markup agar harga dihitung dari harga pokok.");
    let price = priceText;
    if (!priceText) {
      if (new D(unit.cost).lte(0))
        return fail("Harga pokok satuan masih 0, isi harga langsung atau isi harga pokok dulu.");
      price = new D(unit.cost).mul(new D(100).plus(markupText).div(100)).toDecimalPlaces(2, D.ROUND_HALF_UP).toString();
    }

    const dup = item.units
      .find((u) => u.id === unit.id)
      ?.prices.find((p) => p.id !== id && p.level === level && new D(p.minQty).eq(minQty));
    if (dup) return fail("Sudah ada harga untuk kombinasi satuan, level, dan jumlah ini.");

    const data = { level, minQty, price, markupPercent: markupText ? markupText : null };
    try {
      if (existing) await prisma.itemPrice.update({ where: { id }, data });
      else await prisma.itemPrice.create({ data: { itemUnitId: unit.id, ...data } });
    } catch (e) {
      if (errCode(e) === "P2002") return fail("Sudah ada harga untuk kombinasi satuan, level, dan jumlah ini.");
      throw e;
    }
    revalidatePath(back);
    redirect(`${back}?saved=1`);
  }

  if (intent === "delete") {
    const row = item.units.flatMap((u) => u.prices).find((p) => p.id === id);
    if (!row) return fail("Baris harga tidak ditemukan.");
    await prisma.itemPrice.delete({ where: { id } });
    revalidatePath(back);
    return { ok: true, message: "Harga dihapus." };
  }

  return fail("Perintah tidak dikenal.");
}
