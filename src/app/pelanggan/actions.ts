"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import { requirePermission } from "@/lib/core/auth";
import { nextAutoCode } from "@/lib/core/auto-code";
import { checkCode, readParty } from "@/lib/core/party";
import { prisma } from "@/lib/core/prisma";
import { DISCOUNT_TYPES } from "@/lib/catalog/discount";
import { readTaxParty } from "@/lib/sales/tax-party";

const fail = (message: string): Result => ({ ok: false, message });
const errCode = (e: unknown) => (e as { code?: string }).code;

export async function submit(_prev: Result, form: FormData): Promise<Result> {
  const intent = String(form.get("intent") ?? "");
  const id = Number(form.get("id")) || 0;

  if (intent === "save") {
    await requirePermission(id ? "pelanggan.update" : "pelanggan.create");

    const party = readParty(form);
    if (!party.ok) return fail(party.message);

    const taxNumber = String(form.get("taxNumber") ?? "").trim();
    if (taxNumber.length > 30) return fail("NPWP maksimal 30 karakter.");

    const creditDays = Number(form.get("creditDays") || 0);
    if (!Number.isInteger(creditDays) || creditDays < 0 || creditDays > 3650) {
      return fail("Termin kredit 0 sampai 3650 hari.");
    }
    // teks desimal, tidak lewat float
    const creditLimit = String(form.get("creditLimit") ?? "").trim() || "0";
    if (!/^\d{1,16}(\.\d{1,2})?$/.test(creditLimit)) {
      return fail("Batas kredit harus angka tidak negatif, maksimal 2 desimal.");
    }
    const maxDebtDays = Number(form.get("maxDebtDays") || 0);
    if (!Number.isInteger(maxDebtDays) || maxDebtDays < 0 || maxDebtDays > 3650)
      return fail("Limit hari piutang 0 sampai 3650 hari.");
    const nik = String(form.get("nik") ?? "").trim();
    if (nik && !/^\d{16}$/.test(nik)) return fail("NIK harus 16 digit angka.");

    const tax = readTaxParty(form);
    if (typeof tax === "string") return fail(tax);

    const rawBirth = String(form.get("birthDate") ?? "").trim();
    let birthDate: Date | null = null;
    if (rawBirth) {
      const d = new Date(`${rawBirth}T00:00:00.000Z`);
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(rawBirth) ||
        Number.isNaN(d.getTime()) ||
        d > new Date() ||
        d.getUTCFullYear() < 1900
      ) {
        return fail("Tanggal lahir tidak valid.");
      }
      birthDate = d;
    }

    const current = id ? await prisma.customer.findUnique({ where: { id } }) : null;
    if (id && !current) return fail("Data tidak ditemukan.");

    const groupId = Number(form.get("groupId")) || null;
    const regionId = Number(form.get("regionId")) || null;
    const salespersonId = Number(form.get("salespersonId")) || null;
    const coordinatorId = Number(form.get("coordinatorId")) || null;

    if (groupId) {
      const g = await prisma.customerGroup.findUnique({ where: { id: groupId } });
      if (!g || (!g.active && g.id !== current?.groupId)) return fail("Grup pelanggan tidak valid.");
    }
    if (regionId) {
      const r = await prisma.region.findUnique({ where: { id: regionId } });
      if (!r || (!r.active && r.id !== current?.regionId)) return fail("Wilayah tidak valid.");
    }
    if (salespersonId) {
      const s = await prisma.salesperson.findUnique({ where: { id: salespersonId } });
      if (!s || (!s.active && s.id !== current?.salespersonId)) return fail("Sales tidak valid.");
    }
    if (coordinatorId) {
      const s = await prisma.salesperson.findUnique({ where: { id: coordinatorId } });
      if (!s || (!s.active && s.id !== current?.coordinatorId)) return fail("Sales koordinator tidak valid.");
    }

    const discountType = String(form.get("discountType") ?? "GROUP_LINE");
    if (!Object.hasOwn(DISCOUNT_TYPES, discountType)) return fail("Tipe potongan tidak dikenal.");

    const data = {
      ...party.data,
      ...tax,
      discountType: discountType as keyof typeof DISCOUNT_TYPES,
      taxNumber: taxNumber || null,
      creditDays,
      creditLimit,
      nik: nik || null,
      birthDate,
      groupId,
      regionId,
      salespersonId,
      coordinatorId,
      maxDebtDays,
    };

    if (id) {
      await prisma.customer.update({ where: { id }, data }); // kode tidak diubah
    } else {
      const customerCode = String(form.get("code") ?? "").trim();
      if (customerCode) {
        const bad = checkCode(customerCode);
        if (bad) return fail(bad);
      }
      const dup = await prisma.customer.findFirst({
        where: { code: { equals: customerCode, mode: "insensitive" } },
      });
      if (dup) return fail(`Kode "${customerCode}" sudah dipakai.`);
      try {
        // kode kosong berarti kode otomatis menurut Pengaturan > Nomor Transaksi
        await prisma.$transaction(async (tx) =>
          tx.customer.create({ data: { ...data, code: customerCode || (await nextAutoCode(tx, "customer")) } }),
        );
      } catch (e) {
        if (errCode(e) === "P2002") return fail(`Kode "${customerCode}" sudah dipakai.`);
        throw e;
      }
    }
    revalidatePath("/pelanggan");
    return { ok: true, message: id ? "Perubahan disimpan." : "Tersimpan." };
  }

  if (intent === "toggle") {
    await requirePermission("pelanggan.update");
    const row = await prisma.customer.findUnique({ where: { id } });
    if (!row) return fail("Data tidak ditemukan.");
    await prisma.customer.update({ where: { id }, data: { active: !row.active } });
    revalidatePath("/pelanggan");
    return { ok: true, message: row.active ? "Dinonaktifkan." : "Diaktifkan." };
  }

  if (intent === "delete") {
    await requirePermission("pelanggan.delete");
    if (!(await prisma.customer.findUnique({ where: { id } }))) return fail("Data tidak ditemukan.");
    const [docs, points] = await Promise.all([
      prisma.document.count({ where: { customerId: id } }),
      prisma.pointMovement.count({ where: { customerId: id } }),
    ]);
    if (docs + points > 0) {
      return fail(`Tidak bisa dihapus: dipakai ${docs} transaksi dan ${points} catatan poin. Nonaktifkan saja.`);
    }
    try {
      await prisma.customer.delete({ where: { id } });
    } catch (e) {
      if (errCode(e) === "P2003") return fail("Tidak bisa dihapus: sudah dipakai. Nonaktifkan saja.");
      throw e;
    }
    revalidatePath("/pelanggan");
    return { ok: true, message: "Dihapus." };
  }

  return fail("Perintah tidak dikenal.");
}
