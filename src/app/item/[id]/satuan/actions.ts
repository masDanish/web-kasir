"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Result } from "@/components/action-form";
import { requirePermission } from "@/lib/core/auth";
import { idOrNull } from "@/lib/catalog/item";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/core/prisma";

const fail = (message: string): Result => ({ ok: false, message });
const errCode = (e: unknown) => (e as { code?: string }).code;
const D = Prisma.Decimal;

export async function submit(_prev: Result, form: FormData): Promise<Result> {
  const intent = String(form.get("intent") ?? "");
  const id = Number(form.get("id")) || 0; // id baris satuan item (ItemUnit)
  const itemId = idOrNull(form.get("itemId"));
  await requirePermission("item.update");
  if (!itemId) return fail("Item tidak valid.");
  const item = await prisma.item.findUnique({ where: { id: itemId }, include: { units: true } });
  if (!item) return fail("Item tidak ditemukan.");
  const base = item.units.find((u) => new D(u.conversion).eq(1)) ?? null;
  const existing = id ? (item.units.find((u) => u.id === id) ?? null) : null;
  if (id && !existing) return fail("Satuan item tidak ditemukan.");
  const back = `/item/${itemId}/satuan`;

  if (intent === "save") {
    // barcode: kosong boleh; harus unik di semua item
    const barcode = String(form.get("barcode") ?? "").trim();
    if (barcode) {
      if (!/^[\x21-\x7E]{1,40}$/.test(barcode)) return fail("Barcode 1 sampai 40 karakter tanpa spasi.");
      const dup = await prisma.itemUnit.findFirst({
        where: { barcode, id: { not: id } },
        include: { item: true },
      });
      if (dup) return fail(`Barcode "${barcode}" sudah dipakai item ${dup.item.code} - ${dup.item.name}.`);
      const sameCode = await prisma.item.findFirst({
        where: { code: { equals: barcode, mode: "insensitive" }, id: { not: itemId } },
      });
      if (sameCode) return fail(`Barcode "${barcode}" sama dengan kode item ${sameCode.code}.`);
    }

    const commissionText = String(form.get("salesCommission") || "0").trim();
    if (!/^\d{1,16}(\.\d{1,2})?$/.test(commissionText))
      return fail("Komisi sales harus angka 0 atau lebih (maks. 2 desimal).");
    const costText = String(form.get("cost") ?? "").trim();
    if (costText && !/^\d{1,16}(\.\d{1,2})?$/.test(costText))
      return fail("Harga pokok satuan harus angka 0 atau lebih (maks. 2 desimal).");

    const isBase = !!existing && !!base && existing.id === base.id;
    let conversion = new D(1);
    if (!isBase) {
      const convText = String(form.get("conversion") ?? "").trim();
      if (!/^\d{1,10}(\.\d{1,4})?$/.test(convText)) return fail("Konversi harus angka lebih dari 0 (maks. 4 desimal).");
      conversion = new D(convText);
      if (conversion.lte(0)) return fail("Konversi harus lebih dari 0.");
      if (conversion.eq(1)) return fail("Konversi 1 hanya untuk satuan dasar.");
    }
    // harga pokok satuan kosong = harga pokok item x konversi
    const cost = costText ? new D(costText) : new D(item.costPrice).mul(conversion).toDecimalPlaces(2, D.ROUND_HALF_UP);

    if (existing) {
      if (!isBase && !conversion.eq(existing.conversion)) {
        const used = await prisma.itemUnit.findUnique({
          where: { id },
          select: { _count: { select: { docLines: true, stockLines: true } } },
        });
        if (used && used._count.docLines + used._count.stockLines > 0) {
          return fail("Konversi tidak bisa diubah karena satuan ini sudah dipakai transaksi.");
        }
      }
      try {
        await prisma.itemUnit.update({
          where: { id },
          data: { barcode: barcode || null, cost, salesCommission: commissionText, ...(isBase ? {} : { conversion }) },
        });
      } catch (e) {
        if (errCode(e) === "P2002") return fail(`Barcode "${barcode}" sudah dipakai.`);
        throw e;
      }
    } else {
      const unitId = idOrNull(form.get("unitId"));
      if (!unitId) return fail("Satuan wajib dipilih.");
      const unit = await prisma.unit.findUnique({ where: { id: unitId } });
      if (!unit || !unit.active) return fail("Satuan tidak ditemukan atau nonaktif.");
      if (item.units.some((u) => u.unitId === unitId)) return fail("Satuan ini sudah ada pada item.");
      try {
        await prisma.itemUnit.create({
          data: { itemId, unitId, conversion, barcode: barcode || null, cost, salesCommission: commissionText },
        });
      } catch (e) {
        if (errCode(e) === "P2002") return fail(`Barcode "${barcode}" atau satuan sudah dipakai.`);
        throw e;
      }
    }
    revalidatePath(back);
    redirect(`${back}?saved=1`);
  }

  if (intent === "delete") {
    if (!existing) return fail("Satuan item tidak ditemukan.");
    if (base && existing.id === base.id) return fail("Satuan dasar tidak bisa dihapus.");
    const used = await prisma.itemUnit.findUnique({
      where: { id },
      select: { _count: { select: { docLines: true, stockLines: true } } },
    });
    if (used && used._count.docLines + used._count.stockLines > 0) {
      return fail("Tidak bisa dihapus: satuan sudah dipakai transaksi.");
    }
    if ((await prisma.promoItem.count({ where: { itemUnitId: id } })) > 0) {
      return fail("Tidak bisa dihapus: satuan dipakai pada promo.");
    }
    try {
      await prisma.$transaction([
        prisma.itemPrice.deleteMany({ where: { itemUnitId: id } }),
        prisma.itemUnit.delete({ where: { id } }),
      ]);
    } catch (e) {
      if (errCode(e) === "P2003") return fail("Tidak bisa dihapus: sudah dipakai.");
      throw e;
    }
    revalidatePath(back);
    return { ok: true, message: "Satuan dihapus." };
  }

  return fail("Perintah tidak dikenal.");
}
