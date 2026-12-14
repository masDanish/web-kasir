import bcrypt from "bcryptjs";
import { prisma } from "./prisma";

const MAX_ATTEMPTS = 5;
const LOCK_MS = 15 * 60 * 1000;

type Account = { id: number; passwordHash: string; lockedUntil: Date | null };

/** Periksa password, dipakai saat masuk dan saat mengonfirmasi tindakan berbahaya. Lima kali salah mengunci 15 menit. */
export async function verifyPassword(user: Account, password: string): Promise<boolean> {
  if (user.lockedUntil) {
    if (user.lockedUntil > new Date()) return false;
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

  if (failedLogins <= MAX_ATTEMPTS && (await bcrypt.compare(password, user.passwordHash))) {
    await prisma.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null } });
    return true;
  }
  if (failedLogins >= MAX_ATTEMPTS)
    await prisma.user.update({ where: { id: user.id }, data: { lockedUntil: new Date(Date.now() + LOCK_MS) } });
  return false;
}
