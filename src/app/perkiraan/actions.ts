"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import type { Prisma } from "@/generated/prisma/client";
import { ACCOUNT_KEYS } from "@/lib/accounting/account-keys";
import { requirePermission } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";

const fail = (message: string): Result => ({ ok: false, message });

export async function save(_prev: Result, form: FormData): Promise<Result> {
  const { branch } = await requirePermission("perkiraan.update");

  const [accounts, current] = await Promise.all([
    prisma.account.findMany({ select: { id: true, code: true, isGroup: true, active: true } }),
    prisma.accountMapping.findMany({ where: { branchId: branch.id } }),
  ]);
  const byCode = new Map(accounts.map((a) => [a.code.toLowerCase(), a]));
  const before = new Map(current.map((m) => [m.key, m.accountId]));

  // validasi semua baris dulu, baru tulis
  const ops: Prisma.PrismaPromise<unknown>[] = [];
  for (const { key, label, group } of ACCOUNT_KEYS) {
    const raw = String(form.get(`k_${key}`) ?? "").trim();
    const old = before.get(key) ?? null;
    const name = `${group}, ${label} (${key})`;

    if (!raw) {
      if (old !== null) ops.push(prisma.accountMapping.deleteMany({ where: { branchId: branch.id, key } }));
      continue;
    }
    const a = byCode.get(raw.toLowerCase());
    if (!a) return fail(`${name}: akun "${raw}" tidak ditemukan.`);
    if (a.isGroup) return fail(`${name}: akun "${raw}" adalah akun induk, pilih akun detail.`);
    if (!a.active && a.id !== old) return fail(`${name}: akun "${raw}" nonaktif.`);
    if (a.id !== old) {
      ops.push(
        prisma.accountMapping.upsert({
          where: { branchId_key: { branchId: branch.id, key } },
          update: { accountId: a.id },
          create: { branchId: branch.id, key, accountId: a.id },
        }),
      );
    }
  }

  if (ops.length === 0) return { ok: true, message: "Tidak ada perubahan." };
  await prisma.$transaction(ops);
  revalidatePath("/perkiraan");
  return { ok: true, message: `Tersimpan (${ops.length} baris berubah).` };
}
