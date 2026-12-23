// Menghapus pengguna. Yang sudah punya transaksi hanya bisa dinonaktifkan, supaya riwayatnya tetap utuh.
import type { Prisma } from "@/generated/prisma/client";
import { mayGive } from "./limits";

export type Actor = { id: number; role: { permissions: string[]; limits: string[] } };

/** Mengembalikan alasan penolakan, atau null bila sudah dihapus. */
export async function removeUser(tx: Prisma.TransactionClient, actor: Actor, id: number): Promise<string | null> {
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) return "Pengguna tidak ditemukan.";
  if (id === actor.id) return "Akun sendiri tidak bisa dihapus.";
  // dikunci dulu, supaya tidak ada transaksi baru atas nama pengguna ini sesudah dihitung
  await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${id} FOR UPDATE`;
  const target = await tx.user.findUnique({ where: { id }, include: { role: true, branches: true, _count: true } });
  if (!target) return "Pengguna tidak ditemukan.";
  const own = (await tx.userBranch.findMany({ where: { userId: actor.id } })).map((b) => b.branchId);
  const all = actor.role.permissions.includes("*");
  if (!mayGive(actor.role, target.role) || (!all && !target.branches.every((b) => own.includes(b.branchId))))
    return "Anda tidak boleh menghapus user ini.";
  // semua relasi dihitung, termasuk yang boleh kosong (misalnya "dibatalkan oleh"), karena itu juga riwayat
  if (Object.entries(target._count).some(([k, n]) => k !== "branches" && k !== "sessions" && n > 0))
    return "Pengguna ini sudah punya riwayat transaksi, jadi hanya bisa dinonaktifkan.";
  await tx.userBranch.deleteMany({ where: { userId: id } });
  await tx.user.delete({ where: { id } });
  return null;
}
