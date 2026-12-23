"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireSession } from "@/lib/core/auth";
import { landingPage } from "@/lib/core/landing";
import { prisma } from "@/lib/core/prisma";

export async function selectBranch(formData: FormData) {
  const session = await requireSession();
  const branchId = Number(formData.get("branchId"));
  if (!Number.isInteger(branchId)) redirect("/pilih-cabang");

  const link = await prisma.userBranch.findFirst({
    where: { userId: session.userId, branchId, branch: { active: true } },
  });
  if (!link) redirect("/ditolak");

  await prisma.session.update({ where: { id: session.id }, data: { branchId } });
  // buang halaman yang tersimpan di browser: isinya milik cabang lama, atau pengalihan ke halaman ini
  revalidatePath("/", "layout");
  redirect(await landingPage(session.user, branchId));
}
