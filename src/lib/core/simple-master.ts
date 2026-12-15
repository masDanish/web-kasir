import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import { requirePermission } from "./auth";
import { prisma } from "./prisma";

export type SimpleModel = "unit" | "category" | "brand";
export type SimpleRow = { id: number; name: string; description: string | null; active: boolean };
type Data = { name: string; description: string | null; active?: boolean };

export const SIMPLE: Record<SimpleModel, { label: string; permission: string; path: string }> = {
  unit: { label: "Satuan", permission: "satuan", path: "/satuan" },
  category: { label: "Jenis", permission: "jenis", path: "/jenis" },
  brand: { label: "Merek", permission: "merek", path: "/merek" },
};

function whereOf(q: string) {
  if (!q) return {};
  return {
    OR: [
      { name: { contains: q, mode: "insensitive" as const } },
      { description: { contains: q, mode: "insensitive" as const } },
    ],
  };
}

type Ops = {
  count(q: string): Promise<number>;
  list(q: string, skip: number, take: number): Promise<SimpleRow[]>;
  get(id: number): Promise<SimpleRow | null>;
  dup(name: string, exceptId: number): Promise<{ id: number } | null>;
  create(d: Data): Promise<unknown>;
  update(id: number, d: Partial<Data>): Promise<unknown>;
  remove(id: number): Promise<unknown>;
  used(id: number): Promise<number>;
};

const order = [{ name: "asc" as const }, { id: "asc" as const }];

function ops(model: SimpleModel): Ops {
  switch (model) {
    case "unit":
      return {
        count: (q) => prisma.unit.count({ where: whereOf(q) }),
        list: (q, skip, take) => prisma.unit.findMany({ where: whereOf(q), orderBy: order, skip, take }),
        get: (id) => prisma.unit.findUnique({ where: { id } }),
        dup: (name, exceptId) =>
          prisma.unit.findFirst({ where: { name: { equals: name, mode: "insensitive" }, id: { not: exceptId } } }),
        create: (data) => prisma.unit.create({ data }),
        update: (id, data) => prisma.unit.update({ where: { id }, data }),
        remove: (id) => prisma.unit.delete({ where: { id } }),
        used: (id) => prisma.itemUnit.count({ where: { unitId: id } }),
      };
    case "category":
      return {
        count: (q) => prisma.category.count({ where: whereOf(q) }),
        list: (q, skip, take) => prisma.category.findMany({ where: whereOf(q), orderBy: order, skip, take }),
        get: (id) => prisma.category.findUnique({ where: { id } }),
        dup: (name, exceptId) =>
          prisma.category.findFirst({ where: { name: { equals: name, mode: "insensitive" }, id: { not: exceptId } } }),
        create: (data) => prisma.category.create({ data }),
        update: (id, data) => prisma.category.update({ where: { id }, data }),
        remove: (id) => prisma.category.delete({ where: { id } }),
        used: async (id) =>
          (await prisma.item.count({ where: { categoryId: id } })) +
          (await prisma.promoItem.count({ where: { categoryId: id } })),
      };
    case "brand":
      return {
        count: (q) => prisma.brand.count({ where: whereOf(q) }),
        list: (q, skip, take) => prisma.brand.findMany({ where: whereOf(q), orderBy: order, skip, take }),
        get: (id) => prisma.brand.findUnique({ where: { id } }),
        dup: (name, exceptId) =>
          prisma.brand.findFirst({ where: { name: { equals: name, mode: "insensitive" }, id: { not: exceptId } } }),
        create: (data) => prisma.brand.create({ data }),
        update: (id, data) => prisma.brand.update({ where: { id }, data }),
        remove: (id) => prisma.brand.delete({ where: { id } }),
        used: async (id) =>
          (await prisma.item.count({ where: { brandId: id } })) +
          (await prisma.promoItem.count({ where: { brandId: id } })),
      };
  }
}

export const countSimple = (model: SimpleModel, q: string) => ops(model).count(q);
export const listSimple = (model: SimpleModel, q: string, skip: number, take: number) => ops(model).list(q, skip, take);
export const getSimple = (model: SimpleModel, id: number) => ops(model).get(id);

const fail = (message: string): Result => ({ ok: false, message });
const code = (e: unknown) => (e as { code?: string }).code;

export async function runSimple(model: SimpleModel, form: FormData): Promise<Result> {
  const cfg = SIMPLE[model];
  const db = ops(model);
  const intent = String(form.get("intent") ?? "");
  const id = Number(form.get("id")) || 0;

  if (intent === "save") {
    await requirePermission(`${cfg.permission}.${id ? "update" : "create"}`);
    const name = String(form.get("name") ?? "").trim();
    const raw = String(form.get("description") ?? "").trim();
    if (!name) return fail("Nama wajib diisi.");
    if (name.length > 60) return fail("Nama maksimal 60 karakter.");
    if (raw.length > 200) return fail("Keterangan maksimal 200 karakter.");
    const description = raw || null;

    if (id && !(await db.get(id))) return fail("Data tidak ditemukan.");
    if (await db.dup(name, id)) return fail(`${cfg.label} "${name}" sudah ada.`);

    try {
      if (id) await db.update(id, { name, description });
      else await db.create({ name, description });
    } catch (e) {
      // dua permintaan bersamaan lolos cek di atas, tetapi aturan unik database tetap menolak
      if (code(e) === "P2002") return fail(`${cfg.label} "${name}" sudah ada.`);
      throw e;
    }
    revalidatePath(cfg.path);
    return { ok: true, message: id ? "Perubahan disimpan." : "Tersimpan." };
  }

  if (intent === "toggle") {
    await requirePermission(`${cfg.permission}.update`);
    const row = await db.get(id);
    if (!row) return fail("Data tidak ditemukan.");
    await db.update(id, { active: !row.active });
    revalidatePath(cfg.path);
    return { ok: true, message: row.active ? "Dinonaktifkan." : "Diaktifkan." };
  }

  if (intent === "delete") {
    await requirePermission(`${cfg.permission}.delete`);
    if (!(await db.get(id))) return fail("Data tidak ditemukan.");
    const n = await db.used(id);
    if (n > 0) return fail(`Tidak bisa dihapus: dipakai ${n} data. Nonaktifkan saja.`);
    try {
      await db.remove(id);
    } catch (e) {
      if (code(e) === "P2003") return fail("Tidak bisa dihapus: sudah dipakai. Nonaktifkan saja.");
      throw e;
    }
    revalidatePath(cfg.path);
    return { ok: true, message: "Dihapus." };
  }

  return fail("Perintah tidak dikenal.");
}
