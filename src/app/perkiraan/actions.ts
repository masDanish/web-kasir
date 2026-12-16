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

/** Salin akun terpilih dari cabang lain. Akun yang sudah nonaktif di daftar akun tidak ikut. */
export async function copyFrom(_prev: Result, form: FormData): Promise<Result> {
  const { user, branch } = await requirePermission("perkiraan.update");
  const from = Number(form.get("from"));
  if (!Number.isInteger(from) || from <= 0 || from === branch.id) return fail("Pilih cabang asal.");
  const link = await prisma.userBranch.findUnique({
    where: { userId_branchId: { userId: user.id, branchId: from } },
    include: { branch: { select: { name: true } } },
  });
  if (!link) return fail("Cabang asal tidak ditemukan.");
  const all = form.get("mode") === "semua";
  const count = await prisma.$transaction(async (tx) => {
    const [source, own] = await Promise.all([
      tx.accountMapping.findMany({ where: { branchId: from, account: { active: true, isGroup: false } } }),
      tx.accountMapping.findMany({ where: { branchId: branch.id } }),
    ]);
    const before = new Map(own.map((m) => [m.key, m.accountId]));
    const rows = source.filter((m) => (all ? before.get(m.key) !== m.accountId : !before.has(m.key)));
    for (const { key, accountId } of rows)
      await tx.accountMapping.upsert({
        where: { branchId_key: { branchId: branch.id, key } },
        update: { accountId },
        create: { branchId: branch.id, key, accountId },
      });
    return rows.length;
  });
  revalidatePath("/perkiraan");
  return {
    ok: true,
    message: count ? `${count} akun disalin dari ${link.branch.name}.` : "Tidak ada yang perlu disalin.",
  };
}
