"use server";

import { redirect } from "next/navigation";
import { verifyPassword } from "@/lib/core/password";
import { prisma } from "@/lib/core/prisma";
import { createSession, destroySession } from "@/lib/core/session";

const FAILED = { error: "Login gagal. Periksa data, atau coba lagi nanti." };

export async function login(_prev: { error: string }, formData: FormData) {
  const username = String(formData.get("username") ?? "").trim();
  const password = String(formData.get("password") ?? "");

  const user = await prisma.user.findUnique({ where: { username } });
  if (!user?.active || !(await verifyPassword(user, password))) return FAILED;

  await createSession(user.id);
  // sesi baru belum punya cabang; langsung ke sana agar browser tidak menyimpan pengalihan dari dashboard
  redirect("/pilih-cabang");
}

export async function logout() {
  await destroySession();
  redirect("/login");
}
