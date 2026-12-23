import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { cache } from "react";
import { prisma } from "./prisma";

const COOKIE = "session";
const DURATION = 8 * 60 * 60 * 1000; // 8 jam

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

export async function createSession(userId: number, branchId?: number) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + DURATION);

  await prisma.session.create({ data: { id: hash(token), userId, branchId, expiresAt } });

  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export const getSession = cache(async () => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;

  const session = await prisma.session.findUnique({
    where: { id: hash(token) },
    include: { user: { include: { role: true } } },
  });

  if (!session || session.expiresAt < new Date() || !session.user.active) return null;
  return session;
});

export async function destroySession() {
  const store = await cookies();
  const token = store.get(COOKIE)?.value;
  if (token) await prisma.session.deleteMany({ where: { id: hash(token) } });
  store.delete(COOKIE);
}
