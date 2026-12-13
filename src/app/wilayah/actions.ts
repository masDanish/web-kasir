"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import { requirePermission } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";

const fail = (message: string): Result => ({ ok: false, message });

export async function submit(_prev: Result, form: FormData): Promise<Result> {
  const intent = String(form.get("intent") ?? "");
  const id = Number(form.get("id")) || 0;

  if (intent === "save") {
    await requirePermission(id ? "wilayah.update" : "wilayah.create");

    const name = String(form.get("name") ?? "").trim();
    if (!name) return fail("Nama wajib diisi.");
    if (name.length > 60) return fail("Nama maksimal 60 karakter.");
    const parentId = Number(form.get("parentId")) || null;

    if (id && !(await prisma.region.findUnique({ where: { id } }))) return fail("Data tidak ditemukan.");

    if (parentId !== null) {
      if (parentId === id) return fail("Wilayah tidak boleh menjadi induk dirinya sendiri.");
      const parent = await prisma.region.findUnique({ where: { id: parentId } });
      if (!parent) return fail("Induk tidak ditemukan.");
      if (parent.parentId !== null) {
        return fail("Induk harus wilayah utama (maksimal 2 tingkat: wilayah dan sub wilayah).");
      }
      if (id && (await prisma.region.count({ where: { parentId: id } })) > 0) {
        return fail("Wilayah ini punya sub wilayah, tidak bisa dijadikan sub wilayah.");
      }
    }

    const dup = await prisma.region.findFirst({
      where: { name: { equals: name, mode: "insensitive" }, parentId, id: { not: id } },
    });
    if (dup) return fail(`"${name}" sudah ada pada induk yang sama.`);

    if (id) await prisma.region.update({ where: { id }, data: { name, parentId } });
    else await prisma.region.create({ data: { name, parentId } });
    revalidatePath("/wilayah");
    return { ok: true, message: id ? "Perubahan disimpan." : "Tersimpan." };
  }

  if (intent === "toggle") {
    await requirePermission("wilayah.update");
    const row = await prisma.region.findUnique({ where: { id } });
    if (!row) return fail("Data tidak ditemukan.");
    await prisma.region.update({ where: { id }, data: { active: !row.active } });
    revalidatePath("/wilayah");
    return { ok: true, message: row.active ? "Dinonaktifkan." : "Diaktifkan." };
  }

  if (intent === "delete") {
    await requirePermission("wilayah.delete");
    if (!(await prisma.region.findUnique({ where: { id } }))) return fail("Data tidak ditemukan.");
    const [children, customers] = await Promise.all([
      prisma.region.count({ where: { parentId: id } }),
      prisma.customer.count({ where: { regionId: id } }),
    ]);
    if (children + customers > 0) {
      return fail(
        `Tidak bisa dihapus: punya ${children} sub wilayah dan dipakai ${customers} pelanggan. Nonaktifkan saja.`,
      );
    }
    await prisma.region.delete({ where: { id } });
    revalidatePath("/wilayah");
    return { ok: true, message: "Dihapus." };
  }

  return fail("Perintah tidak dikenal.");
}
