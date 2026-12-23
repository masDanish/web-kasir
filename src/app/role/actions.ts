"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import { requirePermission } from "@/lib/core/auth";
import { ALL_LIMITS, mayGive, START_CASHIER } from "@/lib/core/limits";
import { ALL, within } from "@/lib/core/permissions";
import { prisma } from "@/lib/core/prisma";

const fail = (message: string): Result => ({ ok: false, message });
const TAKEN = "Role ini tidak boleh diubah.";

export async function saveRole(_prev: Result, form: FormData): Promise<Result> {
  const id = Number(form.get("id") ?? 0);
  const { user: actor } = await requirePermission(id ? "role.update" : "role.create");
  // batasan dibaca dari centang yang hilang, jadi formulir lama tanpa daftar batasan tidak boleh mengosongkannya diam-diam
  if (form.get("limitsForm") !== "1") return fail("Formulir tidak lengkap. Muat ulang halaman.");

  const name = String(form.get("name") ?? "").trim();
  const permissions = form
    .getAll("permission")
    .map(String)
    .filter((p) => ALL.includes(p));
  const allowed = new Set(form.getAll("allow").map(String));
  const limits = ALL_LIMITS.filter((l) => (l === START_CASHIER ? form.get("startCashier") === "on" : !allowed.has(l)));
  if (!name) return fail("Nama role wajib diisi.");
  if (name.length > 60) return fail("Nama role maksimal 60 karakter.");
  if (!within(actor.role.permissions, permissions)) return fail("Ada hak yang tidak Anda miliki.");
  if (!mayGive(actor.role, { permissions, limits }))
    return fail("Role Anda sendiri dibatasi, jadi batasan yang sama harus ada di role ini.");

  // kosong = semua akun; yang dibatasi tidak bisa memberi lebih dari miliknya sendiri
  const asked = [...new Set(form.getAll("ledgerAccount").map(Number))].filter((n) => Number.isInteger(n) && n > 0);
  const ledgerAccounts = (
    await prisma.account.findMany({ where: { id: { in: asked }, isGroup: false }, select: { id: true } })
  ).map((a) => a.id);
  if (ledgerAccounts.length !== asked.length) return fail("Akun Buku Besar tidak ditemukan. Muat ulang halaman.");
  const own = actor.role.ledgerAccounts;
  if (own.length > 0 && (asked.length === 0 || asked.some((a) => !own.includes(a))))
    return fail("Akun Buku Besar hanya bisa dipilih dari akun yang boleh Anda buka.");

  if (id) {
    const old = await prisma.role.findUnique({ where: { id } });
    if (!old || old.permissions.includes("*") || id === actor.roleId || !mayGive(actor.role, old)) return fail(TAKEN);
  }
  const data = { name, permissions, limits, ledgerAccounts };
  try {
    if (id) await prisma.role.update({ where: { id }, data });
    else await prisma.role.create({ data });
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") return fail("Nama role sudah dipakai.");
    throw e;
  }
  revalidatePath("/", "layout"); // menu samping pengguna role ini ikut berubah
  return { ok: true, message: "Tersimpan." };
}

export async function deleteRole(_prev: Result, form: FormData): Promise<Result> {
  const { user: actor } = await requirePermission("role.delete");
  const id = Number(form.get("id") ?? 0);
  const old = await prisma.role.findUnique({
    where: { id: Number.isInteger(id) ? id : 0 },
    include: { _count: { select: { users: true } } },
  });
  if (!old || old.permissions.includes("*") || id === actor.roleId || !mayGive(actor.role, old)) return fail(TAKEN);
  if (old._count.users > 0) return fail(`Role ${old.name} masih dipakai ${old._count.users} pengguna.`);
  try {
    await prisma.role.delete({ where: { id } });
  } catch (e) {
    if ((e as { code?: string }).code === "P2003") return fail("Role masih dipakai pengguna.");
    throw e;
  }
  revalidatePath("/role");
  return { ok: true, message: "Role dihapus." };
}
