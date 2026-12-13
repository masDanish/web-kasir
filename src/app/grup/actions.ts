"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import { requirePermission } from "@/lib/core/auth";
import { checkDiscount } from "@/lib/catalog/discount";
import { prisma } from "@/lib/core/prisma";

const MAX_LEVEL = 10; // sementara, cek batas level harga di iPOS
const fail = (message: string): Result => ({ ok: false, message });
const errCode = (e: unknown) => (e as { code?: string }).code;

export async function submit(_prev: Result, form: FormData): Promise<Result> {
  const intent = String(form.get("intent") ?? "");
  const id = Number(form.get("id")) || 0;

  if (intent === "save") {
    await requirePermission(id ? "grup.update" : "grup.create");

    const name = String(form.get("name") ?? "").trim();
    if (!name) return fail("Nama wajib diisi.");
    if (name.length > 60) return fail("Nama maksimal 60 karakter.");
    const priceLevel = Number(form.get("priceLevel") || 1);
    if (!Number.isInteger(priceLevel) || priceLevel < 1 || priceLevel > MAX_LEVEL) {
      return fail(`Level harga 1 sampai ${MAX_LEVEL}.`);
    }
    const discount = String(form.get("discount") ?? "").replace(/\s/g, "");
    const badDiscount = checkDiscount(discount);
    if (badDiscount) return fail(badDiscount);

    if (id && !(await prisma.customerGroup.findUnique({ where: { id } }))) return fail("Data tidak ditemukan.");
    const dup = await prisma.customerGroup.findFirst({
      where: { name: { equals: name, mode: "insensitive" }, id: { not: id } },
    });
    if (dup) return fail(`Grup "${name}" sudah ada.`);

    const data = { name, priceLevel, discount: discount || null };
    try {
      if (id) await prisma.customerGroup.update({ where: { id }, data });
      else await prisma.customerGroup.create({ data });
    } catch (e) {
      if (errCode(e) === "P2002") return fail(`Grup "${name}" sudah ada.`);
      throw e;
    }
    revalidatePath("/grup");
    return { ok: true, message: id ? "Perubahan disimpan." : "Tersimpan." };
  }

  if (intent === "toggle") {
    await requirePermission("grup.update");
    const row = await prisma.customerGroup.findUnique({ where: { id } });
    if (!row) return fail("Data tidak ditemukan.");
    await prisma.customerGroup.update({ where: { id }, data: { active: !row.active } });
    revalidatePath("/grup");
    return { ok: true, message: row.active ? "Dinonaktifkan." : "Diaktifkan." };
  }

  if (intent === "delete") {
    await requirePermission("grup.delete");
    if (!(await prisma.customerGroup.findUnique({ where: { id } }))) return fail("Data tidak ditemukan.");
    const [customers, discounts] = await Promise.all([
      prisma.customer.count({ where: { groupId: id } }),
      prisma.groupDiscount.count({ where: { groupId: id } }),
    ]);
    if (customers + discounts > 0) {
      return fail(`Tidak bisa dihapus: dipakai ${customers} pelanggan dan ${discounts} diskon item. Nonaktifkan saja.`);
    }
    try {
      await prisma.customerGroup.delete({ where: { id } });
    } catch (e) {
      if (errCode(e) === "P2003") return fail("Tidak bisa dihapus: sudah dipakai. Nonaktifkan saja.");
      throw e;
    }
    revalidatePath("/grup");
    return { ok: true, message: "Dihapus." };
  }

  return fail("Perintah tidak dikenal.");
}
