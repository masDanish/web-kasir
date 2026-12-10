"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Result } from "@/components/action-form";
import { checkPostableAccount } from "@/lib/account-check";
import { requirePermission } from "@/lib/auth";
import { ACCOUNT_FIELDS, checkItemCode, idOrNull, ITEM_TYPES, type BasicType } from "@/lib/item";
import { prisma } from "@/lib/prisma";

const fail = (message: string): Result => ({ ok: false, message });
const errCode = (e: unknown) => (e as { code?: string }).code;

export async function submit(_prev: Result, form: FormData): Promise<Result> {
  const intent = String(form.get("intent") ?? "");
  const id = Number(form.get("id")) || 0;

  if (intent === "save") {
    await requirePermission(id ? "item.update" : "item.create");

    const name = String(form.get("name") ?? "").trim();
    const type = String(form.get("type") ?? "") as BasicType;
    const rack = String(form.get("rack") ?? "").trim();
    const description = String(form.get("description") ?? "").trim();
    const minStockText = String(form.get("minStock") || "0").trim();
    const costText = String(form.get("costPrice") || "0").trim();

    if (!name) return fail("Nama item wajib diisi.");
    if (name.length > 100) return fail("Nama item maksimal 100 karakter.");
    if (!ITEM_TYPES.includes(type)) return fail("Jenis item tidak valid.");
    if (rack.length > 30) return fail("Rak maksimal 30 karakter.");
    if (description.length > 500) return fail("Keterangan maksimal 500 karakter.");
    if (!/^\d{1,14}(\.\d{1,4})?$/.test(minStockText)) return fail("Stok minimum harus angka 0 atau lebih (maks. 4 desimal).");
    if (!/^\d{1,16}(\.\d{1,2})?$/.test(costText)) return fail("Harga pokok harus angka 0 atau lebih (maks. 2 desimal).");

    const isGoods = type === "GOODS";
    const categoryId = idOrNull(form.get("categoryId"));
    const brandId = idOrNull(form.get("brandId"));
    const supplierId = idOrNull(form.get("supplierId"));
    if (categoryId && !(await prisma.category.findUnique({ where: { id: categoryId } }))) return fail("Jenis tidak ditemukan.");
    if (brandId && !(await prisma.brand.findUnique({ where: { id: brandId } }))) return fail("Merek tidak ditemukan.");
    if (supplierId && !(await prisma.supplier.findUnique({ where: { id: supplierId } }))) return fail("Supplier tidak ditemukan.");

    const existing = id ? await prisma.item.findUnique({ where: { id } }) : null;
    if (id && !existing) return fail("Data tidak ditemukan.");
    if (existing && !(ITEM_TYPES as readonly string[]).includes(existing.type)) {
      return fail("Item rakitan diubah lewat menu rakitan.");
    }

    // akun per item: hanya yang relevan untuk jenisnya, harus akun detail
    const accounts: Record<string, number | null> = {};
    for (const f of ACCOUNT_FIELDS) {
      const value = (f.types as readonly string[]).includes(type) ? idOrNull(form.get(f.field)) : null;
      const current = existing ? (existing as unknown as Record<string, number | null>)[f.field] : null;
      const bad = await checkPostableAccount(value, current, f.label);
      if (bad) return fail(bad);
      accounts[f.field] = value;
    }

    const data = {
      name,
      type,
      categoryId,
      brandId,
      supplierId,
      rack: rack || null,
      description: description || null,
      costPrice: costText,
      forSale: form.get("forSale") === "on",
      // hanya barang yang punya stok
      minStock: isGoods ? minStockText : "0",
      useSerial: isGoods && form.get("useSerial") === "on",
      isConsignment: isGoods && form.get("isConsignment") === "on",
      ...accounts,
    };

    if (existing) {
      if (existing.type !== type) {
        const used = await prisma.item.findUnique({
          where: { id },
          select: { _count: { select: { docLines: true, stockLines: true, movements: true, balances: true } } },
        });
        const c = used?._count;
        if (c && c.docLines + c.stockLines + c.movements + c.balances > 0) {
          return fail("Jenis item tidak bisa diubah karena sudah dipakai transaksi atau punya stok.");
        }
      }
      await prisma.item.update({ where: { id }, data: { ...data, active: form.get("active") === "on" } });
    } else {
      const code = String(form.get("code") ?? "").trim();
      const bad = checkItemCode(code);
      if (bad) return fail(bad);
      const unitId = idOrNull(form.get("unitId"));
      if (!unitId) return fail("Satuan dasar wajib dipilih.");
      const unit = await prisma.unit.findUnique({ where: { id: unitId } });
      if (!unit || !unit.active) return fail("Satuan tidak ditemukan atau nonaktif.");
      const dup = await prisma.item.findFirst({ where: { code: { equals: code, mode: "insensitive" } } });
      if (dup) return fail(`Kode "${code}" sudah dipakai.`);
      try {
        // item dan satuan dasar (konversi 1) dibuat dalam satu transaksi
        await prisma.item.create({ data: { code, ...data, units: { create: { unitId, conversion: "1" } } } });
      } catch (e) {
        if (errCode(e) === "P2002") return fail(`Kode "${code}" sudah dipakai.`);
        throw e;
      }
    }
    revalidatePath("/item");
    redirect("/item?saved=1");
  }

  if (intent === "toggle") {
    await requirePermission("item.update");
    const row = await prisma.item.findUnique({ where: { id } });
    if (!row) return fail("Data tidak ditemukan.");
    await prisma.item.update({ where: { id }, data: { active: !row.active } });
    revalidatePath("/item");
    return { ok: true, message: row.active ? "Dinonaktifkan." : "Diaktifkan." };
  }

  if (intent === "delete") {
    await requirePermission("item.delete");
    const row = await prisma.item.findUnique({
      where: { id },
      select: {
        id: true,
        _count: {
          select: {
            balances: true, movements: true, serials: true, docLines: true, stockLines: true,
            monthlyBalances: true, usedAsComponent: true, layers: true, usedIn: true,
          },
        },
      },
    });
    if (!row) return fail("Data tidak ditemukan.");
    const used = Object.values(row._count).reduce((a, b) => a + b, 0);
    if (used > 0) return fail("Tidak bisa dihapus: item sudah dipakai transaksi, stok, atau rakitan. Nonaktifkan saja.");
    try {
      await prisma.$transaction([
        prisma.groupDiscount.deleteMany({ where: { itemId: id } }),
        prisma.promoItem.deleteMany({ where: { itemId: id } }),
        prisma.assemblyPart.deleteMany({ where: { assemblyId: id } }),
        prisma.itemPrice.deleteMany({ where: { itemUnit: { itemId: id } } }),
        prisma.itemUnit.deleteMany({ where: { itemId: id } }),
        prisma.item.delete({ where: { id } }),
      ]);
    } catch (e) {
      if (errCode(e) === "P2003") return fail("Tidak bisa dihapus: sudah dipakai. Nonaktifkan saja.");
      throw e;
    }
    revalidatePath("/item");
    return { ok: true, message: "Dihapus." };
  }

  return fail("Perintah tidak dikenal.");
}