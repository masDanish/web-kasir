"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import { requirePermission } from "@/lib/core/auth";
import { ALL, within } from "@/lib/core/permissions";
import { prisma } from "@/lib/core/prisma";

const fail = (message: string): Result => ({ ok: false, message });

export async function saveRole(_prev: Result, form: FormData): Promise<Result> {
  const id = Number(form.get("id") ?? 0);
  const remove = form.get("remove") === "on";
  const { user: actor } = await requirePermission(remove ? "role.delete" : id ? "role.update" : "role.create");
  const mine = actor.role.permissions;

  const name = String(form.get("name") ?? "").trim();
  const permissions = form
    .getAll("permission")
    .map(String)
    .filter((p) => ALL.includes(p));
  if (!within(mine, permissions)) return fail("Ada hak yang tidak Anda miliki.");

  if (id) {
    const old = await prisma.role.findUnique({
      where: { id },
      include: { _count: { select: { users: true } } },
    });
    if (!old || old.permissions.includes("*") || id === actor.roleId || !within(mine, old.permissions)) {
      return fail("Role ini tidak boleh diubah.");
    }
    if (remove && old._count.users > 0) return fail("Role masih dipakai user.");
  }
  if (!remove && !name) return fail("Nama role wajib diisi.");

  try {
    if (remove && id) await prisma.role.delete({ where: { id } });
    else if (id) await prisma.role.update({ where: { id }, data: { name, permissions } });
    else await prisma.role.create({ data: { name, permissions } });
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") return fail("Nama role sudah dipakai.");
    throw e;
  }

  revalidatePath("/role");
  return { ok: true, message: "Tersimpan." };
}
