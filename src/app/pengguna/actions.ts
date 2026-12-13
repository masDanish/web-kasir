"use server";

import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import { requirePermission } from "@/lib/core/auth";
import { within } from "@/lib/core/permissions";
import { prisma } from "@/lib/core/prisma";

const fail = (message: string): Result => ({ ok: false, message });
const badPassword = (p: string) => p.length < 8 || Buffer.byteLength(p) > 72;

export async function saveUser(_prev: Result, form: FormData): Promise<Result> {
  const id = Number(form.get("id") ?? 0);
  if (form.get("intent") === "toggle") {
    const { user: actor } = await requirePermission("user.update");
    if (!id || id === actor.id) return fail("Akun sendiri tidak bisa dinonaktifkan dari sini.");
    const target = await prisma.user.findUnique({ where: { id }, include: { role: true, branches: true } });
    const allowed = (
      await prisma.branch.findMany({
        where: actor.role.permissions.includes("*") ? {} : { users: { some: { userId: actor.id } } },
        select: { id: true },
      })
    ).map((b) => b.id);
    if (
      !target ||
      !within(actor.role.permissions, target.role.permissions) ||
      !target.branches.every((b) => allowed.includes(b.branchId))
    )
      return fail("Anda tidak boleh mengubah user ini.");
    const active = !target.active;
    await prisma.$transaction([
      prisma.user.update({ where: { id }, data: { active } }),
      ...(!active ? [prisma.session.deleteMany({ where: { userId: id } })] : []),
    ]);
    revalidatePath("/pengguna");
    return { ok: true, message: active ? "Pengguna diaktifkan." : "Pengguna dinonaktifkan." };
  }
  const { user: actor } = await requirePermission(id ? "user.update" : "user.create");
  const mine = actor.role.permissions;

  const username = String(form.get("username") ?? "").trim();
  const password = String(form.get("password") ?? "");
  const roleId = Number(form.get("roleId"));
  const active = id ? form.get("active") === "on" : true;
  const branchIds = [...new Set(form.getAll("branchId").map(Number))];

  const role = await prisma.role.findUnique({ where: { id: roleId } });
  if (!role || !within(mine, role.permissions)) return fail("Role tidak diizinkan.");
  if (branchIds.length === 0) return fail("Pilih minimal satu cabang.");

  // cabang yang boleh diatur pelaku
  const allowed = (
    await prisma.branch.findMany({
      where: mine.includes("*") ? {} : { users: { some: { userId: actor.id } } },
      select: { id: true },
    })
  ).map((b) => b.id);
  if (!branchIds.every((b) => allowed.includes(b))) return fail("Cabang tidak diizinkan.");

  if ((!id || password) && badPassword(password)) return fail("Password 8 sampai 72 karakter.");
  const passwordHash = password ? await bcrypt.hash(password, 12) : undefined;
  const branches = branchIds.map((branchId) => ({ branchId }));

  if (!id) {
    if (!username) return fail("Username wajib diisi.");
    try {
      await prisma.user.create({
        data: { username, passwordHash: passwordHash!, roleId, branches: { create: branches } },
      });
    } catch (e) {
      if ((e as { code?: string }).code === "P2002") return fail("Username sudah dipakai.");
      throw e;
    }
  } else {
    if (id === actor.id) return fail("Akun sendiri tidak bisa diubah dari sini.");
    const target = await prisma.user.findUnique({
      where: { id },
      include: { role: true, branches: true },
    });
    if (
      !target ||
      !within(mine, target.role.permissions) ||
      !target.branches.every((b) => allowed.includes(b.branchId))
    ) {
      return fail("Anda tidak boleh mengubah user ini.");
    }

    await prisma.$transaction([
      prisma.user.update({
        where: { id },
        data: { roleId, active, passwordHash, branches: { deleteMany: {}, create: branches } },
      }),
      // sesi lama diputus bila dinonaktifkan atau password diganti
      ...(!active || password ? [prisma.session.deleteMany({ where: { userId: id } })] : []),
    ]);
  }

  revalidatePath("/pengguna");
  return { ok: true, message: "Tersimpan." };
}
