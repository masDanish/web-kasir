"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { loginBranch, landingPage } from "@/lib/core/landing";
import { verifyPassword } from "@/lib/core/password";
import { prisma } from "@/lib/core/prisma";
import { createSession, destroySession } from "@/lib/core/session";

const FAILED = { error: "Login gagal. Periksa data, atau coba lagi nanti." };

export async function login(_prev: { error: string }, formData: FormData) {
  const username = String(formData.get("username") ?? "").trim();
  const password = String(formData.get("password") ?? "");

  const user = await prisma.user.findUnique({ where: { username }, include: { role: true } });
  if (!user?.active || !(await verifyPassword(user, password))) return FAILED;

  const branchId = await loginBranch(user);
  await createSession(user.id, branchId ?? undefined);
  if (branchId) {
    revalidatePath("/", "layout");
    redirect(await landingPage(user, branchId));
  }
  // sesi baru belum punya cabang; langsung ke sana agar browser tidak menyimpan pengalihan dari dashboard
  redirect("/pilih-cabang");
}

export async function logout() {
  await destroySession();
  redirect("/login");
}
