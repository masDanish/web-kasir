// Halaman pertama sesudah masuk, mengikuti kelompok akses dan pengguna seperti iPOS.
import { generalOf } from "./app-settings";
import { can } from "./auth";
import { prisma } from "./prisma";

type LoginUser = {
  id: number;
  shiftLogin: boolean;
  loginGeneral: boolean;
  role: { permissions: string[]; limits: string[] };
};

/** Cabang yang langsung dibuka: "Sesuai Pengaturan Umum" dan masih boleh diakses; null = pengguna memilih sendiri. */
export async function loginBranch(user: LoginUser): Promise<number | null> {
  if (!user.loginGeneral) return null;
  const { loginBranchId } = await generalOf(prisma);
  if (!loginBranchId) return null;
  const link = await prisma.userBranch.findFirst({
    where: { userId: user.id, branchId: loginBranchId, branch: { active: true } },
    select: { branchId: true },
  });
  return link?.branchId ?? null;
}

export async function landingPage(user: LoginUser, branchId: number): Promise<string> {
  if (!can(user.role.permissions, "kasir.create")) return "/";
  if (user.shiftLogin) {
    const open = await prisma.cashierShift.findFirst({
      where: { userId: user.id, branchId, closedAt: null },
      select: { id: true },
    });
    if (!open) return "/kasir/shift";
  }
  return user.role.limits.includes("mulaikasir") ? "/kasir" : "/";
}
