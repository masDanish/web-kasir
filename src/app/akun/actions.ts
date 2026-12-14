"use server";

import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";
import type { Result } from "@/components/action-form";
import { requireSession } from "@/lib/core/auth";
import { verifyPassword } from "@/lib/core/password";
import { prisma } from "@/lib/core/prisma";
import { destroySession } from "@/lib/core/session";

const fail = (message: string): Result => ({ ok: false, message });

export async function changePassword(_prev: Result, form: FormData): Promise<Result> {
  const { user } = await requireSession();

  const current = String(form.get("current") ?? "");
  const next = String(form.get("next") ?? "");
  const confirm = String(form.get("confirm") ?? "");

  // isian baru diperiksa dulu, supaya salah ketik tidak dihitung sebagai percobaan password
  if (next.length < 8 || Buffer.byteLength(next) > 72) return fail("Password baru 8 sampai 72 karakter.");
  if (next !== confirm) return fail("Konfirmasi tidak sama.");
  if (next === current) return fail("Password baru harus berbeda.");
  if (!(await verifyPassword(user, current)))
    return fail("Password lama salah. Lima kali salah mengunci akun selama 15 menit.");

  await prisma.$transaction([
    prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: await bcrypt.hash(next, 12), failedLogins: 0, lockedUntil: null },
    }),
    prisma.session.deleteMany({ where: { userId: user.id } }),
  ]);

  await destroySession();
  redirect("/login");
}
