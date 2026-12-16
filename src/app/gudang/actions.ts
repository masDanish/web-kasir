"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import { requirePermission } from "@/lib/core/auth";
import { checkCode } from "@/lib/core/party";
import { prisma } from "@/lib/core/prisma";

const fail = (message: string): Result => ({ ok: false, message });
const errCode = (e: unknown) => (e as { code?: string }).code;

export async function submit(_prev: Result, form: FormData): Promise<Result> {
  const intent = String(form.get("intent") ?? "");
  const id = Number(form.get("id")) || 0;

  if (intent === "save") {
    const { branch } = await requirePermission(id ? "gudang.update" : "gudang.create");

    const name = String(form.get("name") ?? "").trim();
    const address = String(form.get("address") ?? "").trim();
    const phone = String(form.get("phone") ?? "").trim();
    const fax = String(form.get("fax") ?? "").trim();
    if (!name) return fail("Nama wajib diisi.");
    if (name.length > 100) return fail("Nama maksimal 100 karakter.");
    if (address.length > 300) return fail("Alamat maksimal 300 karakter.");
    if (phone.length > 30) return fail("Telepon maksimal 30 karakter.");
    if (fax.length > 30) return fail("Fax maksimal 30 karakter.");
    const data = { name, address: address || null, phone: phone || null, fax: fax || null };

    if (id) {
      // hanya gudang milik cabang yang sedang dipilih
      const own = await prisma.warehouse.findFirst({ where: { id, branchId: branch.id, isTransit: false } });
      if (!own) return fail("Data tidak ditemukan.");
      await prisma.warehouse.update({ where: { id }, data }); // kode tidak diubah
    } else {
      const wCode = String(form.get("code") ?? "").trim();
      const bad = checkCode(wCode);
      if (bad) return fail(bad);
      const dup = await prisma.warehouse.findFirst({
        where: { code: { equals: wCode, mode: "insensitive" } },
      });
      if (dup) return fail(`Kode "${wCode}" sudah dipakai (kode gudang unik di semua cabang).`);
      try {
        await prisma.warehouse.create({ data: { code: wCode, branchId: branch.id, ...data } });
      } catch (e) {
        if (errCode(e) === "P2002") return fail(`Kode "${wCode}" sudah dipakai.`);
        throw e;
      }
    }
    revalidatePath("/gudang");
    return { ok: true, message: id ? "Perubahan disimpan." : "Tersimpan." };
  }

  if (intent === "toggle") {
    const { branch } = await requirePermission("gudang.update");
    const row = await prisma.warehouse.findFirst({ where: { id, branchId: branch.id, isTransit: false } });
    if (!row) return fail("Data tidak ditemukan.");
    if (row.active) {
      const others = await prisma.warehouse.count({
        where: { branchId: branch.id, active: true, id: { not: id } },
      });
      if (others === 0) return fail("Tidak bisa dinonaktifkan: ini gudang aktif terakhir di cabang ini.");
    }
    await prisma.warehouse.update({ where: { id }, data: { active: !row.active } });
    revalidatePath("/gudang");
    return { ok: true, message: row.active ? "Dinonaktifkan." : "Diaktifkan." };
  }

  if (intent === "delete") {
    const { branch } = await requirePermission("gudang.delete");
    const row = await prisma.warehouse.findFirst({ where: { id, branchId: branch.id, isTransit: false } });
    if (!row) return fail("Data tidak ditemukan.");

    const counts = await Promise.all([
      prisma.stockBalance.count({ where: { warehouseId: id } }),
      prisma.stockMovement.count({ where: { warehouseId: id } }),
      prisma.document.count({ where: { warehouseId: id } }),
      prisma.stockDocument.count({ where: { OR: [{ fromWarehouseId: id }, { toWarehouseId: id }] } }),
      prisma.itemSerial.count({ where: { warehouseId: id } }),
      prisma.serialHistory.count({ where: { warehouseId: id } }),
      prisma.stockLayer.count({ where: { warehouseId: id } }),
      prisma.itemMonthlyBalance.count({ where: { warehouseId: id } }),
    ]);
    const used = counts.reduce((a, b) => a + b, 0);
    if (used > 0) {
      return fail(`Tidak bisa dihapus: dipakai ${used} catatan stok atau transaksi. Nonaktifkan saja.`);
    }
    if (row.active) {
      const others = await prisma.warehouse.count({
        where: { branchId: branch.id, active: true, id: { not: id } },
      });
      if (others === 0) return fail("Tidak bisa dihapus: ini gudang aktif terakhir di cabang ini.");
    }
    try {
      await prisma.warehouse.delete({ where: { id } });
    } catch (e) {
      if (errCode(e) === "P2003") return fail("Tidak bisa dihapus: sudah dipakai. Nonaktifkan saja.");
      throw e;
    }
    revalidatePath("/gudang");
    return { ok: true, message: "Dihapus." };
  }

  return fail("Perintah tidak dikenal.");
}
