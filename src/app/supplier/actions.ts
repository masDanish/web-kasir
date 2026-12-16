"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import { requirePermission } from "@/lib/core/auth";
import { nextAutoCode } from "@/lib/core/auto-code";
import { checkCode, readParty } from "@/lib/core/party";
import { prisma } from "@/lib/core/prisma";

const fail = (message: string): Result => ({ ok: false, message });
const errCode = (e: unknown) => (e as { code?: string }).code;

export async function submit(_prev: Result, form: FormData): Promise<Result> {
  const intent = String(form.get("intent") ?? "");
  const id = Number(form.get("id")) || 0;

  if (intent === "save") {
    await requirePermission(id ? "supplier.update" : "supplier.create");

    const party = readParty(form);
    if (!party.ok) return fail(party.message);
    const taxNumber = String(form.get("taxNumber") ?? "").trim();
    if (taxNumber.length > 30) return fail("NPWP maksimal 30 karakter.");
    const creditDays = Number(form.get("creditDays") || 0);
    if (!Number.isInteger(creditDays) || creditDays < 0 || creditDays > 3650) {
      return fail("Termin kredit 0 sampai 3650 hari.");
    }
    const data = { ...party.data, taxNumber: taxNumber || null, creditDays };

    if (id) {
      if (!(await prisma.supplier.findUnique({ where: { id } }))) return fail("Data tidak ditemukan.");
      await prisma.supplier.update({ where: { id }, data }); // kode sengaja tidak diubah
    } else {
      const supplierCode = String(form.get("code") ?? "").trim();
      if (supplierCode) {
        const bad = checkCode(supplierCode);
        if (bad) return fail(bad);
      }
      const dup = await prisma.supplier.findFirst({
        where: { code: { equals: supplierCode, mode: "insensitive" } },
      });
      if (dup) return fail(`Kode "${supplierCode}" sudah dipakai.`);
      try {
        // kode kosong berarti kode otomatis menurut Pengaturan > Nomor Transaksi
        await prisma.$transaction(async (tx) =>
          tx.supplier.create({ data: { ...data, code: supplierCode || (await nextAutoCode(tx, "supplier")) } }),
        );
      } catch (e) {
        if (errCode(e) === "P2002") return fail(`Kode "${supplierCode}" sudah dipakai.`);
        throw e;
      }
    }
    revalidatePath("/supplier");
    return { ok: true, message: id ? "Perubahan disimpan." : "Tersimpan." };
  }

  if (intent === "toggle") {
    await requirePermission("supplier.update");
    const row = await prisma.supplier.findUnique({ where: { id } });
    if (!row) return fail("Data tidak ditemukan.");
    await prisma.supplier.update({ where: { id }, data: { active: !row.active } });
    revalidatePath("/supplier");
    return { ok: true, message: row.active ? "Dinonaktifkan." : "Diaktifkan." };
  }

  if (intent === "delete") {
    await requirePermission("supplier.delete");
    if (!(await prisma.supplier.findUnique({ where: { id } }))) return fail("Data tidak ditemukan.");
    const [docs, items] = await Promise.all([
      prisma.document.count({ where: { supplierId: id } }),
      prisma.item.count({ where: { supplierId: id } }),
    ]);
    if (docs + items > 0) {
      return fail(`Tidak bisa dihapus: dipakai ${docs} transaksi dan ${items} item. Nonaktifkan saja.`);
    }
    try {
      await prisma.supplier.delete({ where: { id } });
    } catch (e) {
      if (errCode(e) === "P2003") return fail("Tidak bisa dihapus: sudah dipakai. Nonaktifkan saja.");
      throw e;
    }
    revalidatePath("/supplier");
    return { ok: true, message: "Dihapus." };
  }

  return fail("Perintah tidak dikenal.");
}
