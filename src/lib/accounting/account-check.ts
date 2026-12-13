import { prisma } from "../core/prisma";

// kembalikan pesan kesalahan, atau null bila akun sah dipakai
export async function checkPostableAccount(
  id: number | null,
  currentId: number | null | undefined,
  label: string,
): Promise<string | null> {
  if (id === null) return null;
  const a = await prisma.account.findUnique({ where: { id } });
  if (!a) return `${label} tidak ditemukan.`;
  if (a.isGroup) return `${label} harus akun detail, bukan akun induk.`;
  if (!a.active && id !== currentId) return `${label} nonaktif.`;
  return null;
}
