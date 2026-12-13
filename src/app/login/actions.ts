"use server";

import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/core/prisma";
import { createSession, destroySession } from "@/lib/core/session";

const MAX_ATTEMPTS = 5;
const LOCK_MS = 15 * 60 * 1000;
const FAILED = { error: "Login gagal. Periksa data, atau coba lagi nanti." };

export async function login(_prev: { error: string }, formData: FormData) {
  const username = String(formData.get("username") ?? "").trim();
  const password = String(formData.get("password") ?? "");

  const user = await prisma.user.findUnique({ where: { username } });
  if (!user || !user.active) return FAILED;

  if (user.lockedUntil) {
    if (user.lockedUntil > new Date()) return FAILED;
    // masa kunci habis, hitungan mulai lagi
    await prisma.user.updateMany({
      where: { id: user.id, lockedUntil: user.lockedUntil },
      data: { failedLogins: 0, lockedUntil: null },
    });
  }

  // dihitung sebelum cek password agar percobaan serentak ikut terhitung
  const { failedLogins } = await prisma.user.update({
    where: { id: user.id },
    data: { failedLogins: { increment: 1 } },
    select: { failedLogins: true },
  });

  const valid = failedLogins <= MAX_ATTEMPTS && (await bcrypt.compare(password, user.passwordHash));

  if (!valid) {
    if (failedLogins >= MAX_ATTEMPTS) {
      await prisma.user.update({
        where: { id: user.id },
        data: { lockedUntil: new Date(Date.now() + LOCK_MS) },
      });
    }
    return FAILED;
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { failedLogins: 0, lockedUntil: null },
  });
  await createSession(user.id);
  // sesi baru belum punya cabang; langsung ke sana agar browser tidak menyimpan pengalihan dari dashboard
  redirect("/pilih-cabang");
}

export async function logout() {
  await destroySession();
  redirect("/login");
}
