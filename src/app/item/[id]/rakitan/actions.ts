"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Result } from "@/components/action-form";
import { Prisma } from "@/generated/prisma/client";
import { wouldCreateCycle } from "@/lib/catalog/assembly";
import { requirePermission } from "@/lib/core/auth";
import { idOrNull } from "@/lib/catalog/item";
import { prisma } from "@/lib/core/prisma";

const fail = (message: string): Result => ({ ok: false, message });
const D = Prisma.Decimal;

export async function submit(_prev: Result, form: FormData): Promise<Result> {
  const intent = String(form.get("intent") ?? "");
  const assemblyId = idOrNull(form.get("assemblyId"));
  await requirePermission("item.update");
  if (!assemblyId) return fail("Item tidak valid.");
  const assembly = await prisma.item.findUnique({ where: { id: assemblyId } });
  if (!assembly) return fail("Item tidak ditemukan.");
  if (assembly.type !== "ASSEMBLY") return fail("Hanya item berjenis Rakitan yang punya komponen.");
  const back = `/item/${assemblyId}/rakitan`;

  if (intent === "save") {
    const qty = String(form.get("qty") ?? "").trim();
    if (!/^\d{1,10}(\.\d{1,4})?$/.test(qty) || new D(qty).lte(0))
      return fail("Jumlah harus angka lebih dari 0 (maks. 4 desimal).");

    const editingId = idOrNull(form.get("componentId"));
    if (editingId) {
      // ubah: hanya jumlah
      const row = await prisma.assemblyPart.findUnique({
        where: { assemblyId_componentId: { assemblyId, componentId: editingId } },
      });
      if (!row) return fail("Komponen tidak ditemukan.");
      await prisma.assemblyPart.update({
        where: { assemblyId_componentId: { assemblyId, componentId: editingId } },
        data: { qty },
      });
    } else {
      const code = String(form.get("componentCode") ?? "").trim();
      if (!code) return fail("Kode item atau barcode komponen wajib diisi.");
      let component = await prisma.item.findFirst({ where: { code: { equals: code, mode: "insensitive" } } });
      if (!component) {
        const byBarcode = await prisma.itemUnit.findFirst({ where: { barcode: code }, include: { item: true } });
        component = byBarcode?.item ?? null;
      }
      if (!component) return fail(`Item "${code}" tidak ditemukan.`);
      if (!component.active) return fail("Item nonaktif tidak bisa menjadi komponen.");
      if (component.type !== "GOODS" && component.type !== "ASSEMBLY") {
        return fail("Komponen harus berupa Barang atau Rakitan, bukan Jasa atau Non Inventory.");
      }
      if (component.useSerial)
        return fail(`Item ${component.code} memakai nomor seri, belum bisa menjadi komponen rakitan.`);
      if (component.id === assemblyId) return fail("Rakitan tidak boleh memakai dirinya sendiri sebagai komponen.");
      if (
        await prisma.assemblyPart.findUnique({
          where: { assemblyId_componentId: { assemblyId, componentId: component.id } },
        })
      ) {
        return fail("Item ini sudah menjadi komponen. Ubah jumlahnya dari daftar komponen.");
      }

      // cek rakitan melingkar pada seluruh graf komponen
      const all = await prisma.assemblyPart.findMany({ select: { assemblyId: true, componentId: true } });
      const edges = new Map<number, number[]>();
      for (const e of all) edges.set(e.assemblyId, [...(edges.get(e.assemblyId) ?? []), e.componentId]);
      if (wouldCreateCycle(edges, assemblyId, component.id)) {
        return fail(
          `Ditolak: ${component.code} sudah memakai ${assembly.code} (langsung atau lewat rakitan lain), sehingga rakitan menjadi melingkar.`,
        );
      }
      await prisma.assemblyPart.create({ data: { assemblyId, componentId: component.id, qty } });
    }
    revalidatePath(back);
    redirect(`${back}?saved=1`);
  }

  if (intent === "delete") {
    const componentId = idOrNull(form.get("componentId"));
    if (!componentId) return fail("Komponen tidak valid.");
    const row = await prisma.assemblyPart.findUnique({
      where: { assemblyId_componentId: { assemblyId, componentId } },
    });
    if (!row) return fail("Komponen tidak ditemukan.");
    await prisma.assemblyPart.delete({ where: { assemblyId_componentId: { assemblyId, componentId } } });
    revalidatePath(back);
    return { ok: true, message: "Komponen dihapus." };
  }

  return fail("Perintah tidak dikenal.");
}
