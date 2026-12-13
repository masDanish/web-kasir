"use server";

import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";
import type { Result } from "@/components/action-form";
import { requireSession } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";
import { destroySession } from "@/lib/core/session";

const fail = (message: string): Result => ({ ok: false, message });

export async function changePassword(_prev: Result, form: FormData): Promise<Result> {
  const { user } = await requireSession();

  const current = String(form.get("current") ?? "");
  const next = String(form.get("next") ?? "");
  const confirm = String(form.get("confirm") ?? "");

  const me = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  if (me.lockedUntil && me.lockedUntil > new Date()) return fail("Akun terkunci sementara.");

  if (!(await bcrypt.compare(current, me.passwordHash))) {
    const failed = me.failedLogins + 1;
    await prisma.user.update({
      where: { id: me.id },
      data: {
        failedLogins: failed,
        lockedUntil: failed >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : null,
      },
    });
    return fail("Password lama salah.");
  }

  if (next.length < 8) return fail("Password baru minimal 8 karakter.");
  if (next !== confirm) return fail("Konfirmasi tidak sama.");
  if (next === current) return fail("Password baru harus berbeda.");

  await prisma.$transaction([
    prisma.user.update({
      where: { id: me.id },
      data: { passwordHash: await bcrypt.hash(next, 12), failedLogins: 0, lockedUntil: null },
    }),
    prisma.session.deleteMany({ where: { userId: me.id } }),
  ]);

  await destroySession();
  redirect("/login");
}
