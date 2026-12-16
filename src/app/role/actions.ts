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

  // kosong = semua akun; yang dibatasi tidak bisa memberi lebih dari miliknya sendiri
  const asked = [...new Set(form.getAll("ledgerAccount").map(Number))].filter((n) => Number.isInteger(n) && n > 0);
  const ledgerAccounts = (
    await prisma.account.findMany({ where: { id: { in: asked }, isGroup: false }, select: { id: true } })
  ).map((a) => a.id);
  if (ledgerAccounts.length !== asked.length) return fail("Akun Buku Besar tidak ditemukan. Muat ulang halaman.");
  const own = actor.role.ledgerAccounts;
  if (!remove && own.length > 0 && (asked.length === 0 || asked.some((a) => !own.includes(a))))
    return fail("Akun Buku Besar hanya bisa dipilih dari akun yang boleh Anda buka.");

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
    else if (id) await prisma.role.update({ where: { id }, data: { name, permissions, ledgerAccounts } });
    else await prisma.role.create({ data: { name, permissions, ledgerAccounts } });
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") return fail("Nama role sudah dipakai.");
    throw e;
  }

  revalidatePath("/role");
  return { ok: true, message: "Tersimpan." };
}
