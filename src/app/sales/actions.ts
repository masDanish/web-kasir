"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import { requirePermission } from "@/lib/core/auth";
import { checkCode, readParty } from "@/lib/core/party";
import { prisma } from "@/lib/core/prisma";

const fail = (message: string): Result => ({ ok: false, message });
const errCode = (e: unknown) => (e as { code?: string }).code;

export async function submit(_prev: Result, form: FormData): Promise<Result> {
  const intent = String(form.get("intent") ?? "");
  const id = Number(form.get("id")) || 0;

  if (intent === "save") {
    await requirePermission(id ? "sales.update" : "sales.create");

    const party = readParty(form);
    if (!party.ok) return fail(party.message);

    // teks desimal, tidak lewat float
    const rate = String(form.get("commissionRate") ?? "").trim() || "0";
    if (!/^\d{1,3}(\.\d{1,2})?$/.test(rate) || Number(rate) > 100) {
      return fail("Komisi persen 0 sampai 100, maksimal 2 desimal.");
    }
    const amount = String(form.get("commissionAmount") ?? "").trim() || "0";
    if (!/^\d{1,16}(\.\d{1,2})?$/.test(amount)) {
      return fail("Komisi nominal harus angka tidak negatif, maksimal 2 desimal.");
    }
    const data = { ...party.data, commissionRate: rate, commissionAmount: amount };

    if (id) {
      if (!(await prisma.salesperson.findUnique({ where: { id } }))) return fail("Data tidak ditemukan.");
      await prisma.salesperson.update({ where: { id }, data }); // kode tidak diubah
    } else {
      const salesCode = String(form.get("code") ?? "").trim();
      const bad = checkCode(salesCode);
      if (bad) return fail(bad);
      const dup = await prisma.salesperson.findFirst({
        where: { code: { equals: salesCode, mode: "insensitive" } },
      });
      if (dup) return fail(`Kode "${salesCode}" sudah dipakai.`);
      try {
        await prisma.salesperson.create({ data: { code: salesCode, ...data } });
      } catch (e) {
        if (errCode(e) === "P2002") return fail(`Kode "${salesCode}" sudah dipakai.`);
        throw e;
      }
    }
    revalidatePath("/sales");
    return { ok: true, message: id ? "Perubahan disimpan." : "Tersimpan." };
  }

  if (intent === "toggle") {
    await requirePermission("sales.update");
    const row = await prisma.salesperson.findUnique({ where: { id } });
    if (!row) return fail("Data tidak ditemukan.");
    await prisma.salesperson.update({ where: { id }, data: { active: !row.active } });
    revalidatePath("/sales");
    return { ok: true, message: row.active ? "Dinonaktifkan." : "Diaktifkan." };
  }

  if (intent === "delete") {
    await requirePermission("sales.delete");
    if (!(await prisma.salesperson.findUnique({ where: { id } }))) return fail("Data tidak ditemukan.");
    const [docs, customers] = await Promise.all([
      prisma.documentSales.count({ where: { salespersonId: id } }),
      prisma.customer.count({ where: { OR: [{ salespersonId: id }, { coordinatorId: id }] } }),
    ]);
    if (docs + customers > 0) {
      return fail(`Tidak bisa dihapus: dipakai ${docs} transaksi dan ${customers} pelanggan. Nonaktifkan saja.`);
    }
    try {
      await prisma.salesperson.delete({ where: { id } });
    } catch (e) {
      if (errCode(e) === "P2003") return fail("Tidak bisa dihapus: sudah dipakai. Nonaktifkan saja.");
      throw e;
    }
    revalidatePath("/sales");
    return { ok: true, message: "Dihapus." };
  }

  return fail("Perintah tidak dikenal.");
}
