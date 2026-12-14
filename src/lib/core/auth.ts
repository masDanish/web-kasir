import { redirect } from "next/navigation";
import { prisma } from "./prisma";
import { getSession } from "./session";

export function can(permissions: string[], permission: string) {
  return permissions.includes("*") || permissions.includes(permission);
}

export async function requireSession() {
  const session = await getSession();
  if (!session) redirect("/login");
  return session;
}

export async function requireBranch() {
  const session = await requireSession();
  if (!session.branchId) redirect("/pilih-cabang");

  // dicek setiap kali, karena akses bisa dicabut kapan saja
  const link = await prisma.userBranch.findUnique({
    where: { userId_branchId: { userId: session.userId, branchId: session.branchId } },
    include: { branch: true },
  });
  if (!link || !link.branch.active) redirect("/pilih-cabang");

  return { session, user: session.user, branch: link.branch };
}

export async function requirePermission(permission: string) {
  const context = await requireBranch();
  if (!can(context.user.role.permissions, permission)) redirect("/ditolak");
  return context;
}

export const isAdmin = (permissions: string[]) => permissions.includes("*");

/** Untuk tindakan yang menyentuh seluruh data. Hak per menu tidak cukup, hanya role Admin. */
export async function requireAdmin() {
  const context = await requireBranch();
  if (!isAdmin(context.user.role.permissions)) redirect("/ditolak");
  return context;
}

/** Untuk route API: sama ketatnya dengan requirePermission, tetapi mengembalikan null alih-alih mengalihkan halaman. */
export async function apiContext(permission: string) {
  const session = await getSession();
  if (!session?.branchId || !can(session.user.role.permissions, permission)) return null;
  const link = await prisma.userBranch.findUnique({
    where: { userId_branchId: { userId: session.userId, branchId: session.branchId } },
    include: { branch: true },
  });
  if (!link?.branch.active) return null;
  return { user: session.user, branch: link.branch };
}
