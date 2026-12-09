"use server";

import { redirect } from "next/navigation";
import { requireSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function selectBranch(formData: FormData) {
  const session = await requireSession();
  const branchId = Number(formData.get("branchId"));
  if (!Number.isInteger(branchId)) redirect("/pilih-cabang");

  const link = await prisma.userBranch.findFirst({
    where: { userId: session.userId, branchId, branch: { active: true } },
  });
  if (!link) redirect("/ditolak");

  await prisma.session.update({ where: { id: session.id }, data: { branchId } });
  redirect("/");
}