"use server";

import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import { requirePermission } from "@/lib/core/auth";
import { mayGive } from "@/lib/core/limits";
import { prisma } from "@/lib/core/prisma";
import { removeUser } from "@/lib/core/user";

const fail = (message: string): Result => ({ ok: false, message });
const badPassword = (p: string) => p.length < 8 || Buffer.byteLength(p) > 72;

export async function deleteUser(_prev: Result, form: FormData): Promise<Result> {
  const { user: actor } = await requirePermission("user.delete");
  const bad = await prisma.$transaction((tx) => removeUser(tx, actor, Number(form.get("id"))));
  if (bad) return fail(bad);
  revalidatePath("/pengguna");
  return { ok: true, message: "Pengguna dihapus." };
}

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
    if (!target || !mayGive(actor.role, target.role) || !target.branches.every((b) => allowed.includes(b.branchId)))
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
  const fullName = String(form.get("fullName") ?? "").trim();
  if (fullName.length > 60) return fail("Nama user maksimal 60 karakter.");
  const profile = {
    fullName: fullName || null,
    shiftLogin: form.get("shiftLogin") === "on",
    loginGeneral: form.get("loginGeneral") === "on",
  };
  const active = id ? form.get("active") === "on" : true;
  const branchIds = [...new Set(form.getAll("branchId").map(Number))];

  const role = await prisma.role.findUnique({ where: { id: roleId } });
  if (!role || !mayGive(actor.role, role)) return fail("Role tidak diizinkan.");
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
  if (password !== String(form.get("confirm") ?? "")) return fail("Konfirmasi password tidak sama.");
  const passwordHash = password ? await bcrypt.hash(password, 12) : undefined;
  const branches = branchIds.map((branchId) => ({ branchId }));

  if (!id) {
    if (!username) return fail("Username wajib diisi.");
    try {
      await prisma.user.create({
        data: { ...profile, username, passwordHash: passwordHash!, roleId, branches: { create: branches } },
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
    if (!target || !mayGive(actor.role, target.role) || !target.branches.every((b) => allowed.includes(b.branchId))) {
      return fail("Anda tidak boleh mengubah user ini.");
    }

    await prisma.$transaction([
      prisma.user.update({
        where: { id },
        data: { ...profile, roleId, active, passwordHash, branches: { deleteMany: {}, create: branches } },
      }),
      // sesi lama diputus bila dinonaktifkan atau password diganti
      ...(!active || password ? [prisma.session.deleteMany({ where: { userId: id } })] : []),
    ]);
  }

  revalidatePath("/pengguna");
  return { ok: true, message: "Tersimpan." };
}
