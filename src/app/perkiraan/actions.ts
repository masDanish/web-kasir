"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import type { Prisma } from "@/generated/prisma/client";
import { ACCOUNT_KEYS } from "@/lib/accounting/account-keys";
import { requirePermission } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";

const fail = (message: string): Result => ({ ok: false, message });

/** Cabang yang diatur harus cabang yang boleh dibuka pengguna ini. */
async function targetBranch(userId: number, raw: FormDataEntryValue | null) {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) return null;
  const link = await prisma.userBranch.findUnique({
    where: { userId_branchId: { userId, branchId: id } },
    include: { branch: { select: { id: true, name: true, active: true } } },
  });
  return link?.branch.active ? link.branch : null;
}

export async function save(_prev: Result, form: FormData): Promise<Result> {
  const { user } = await requirePermission("perkiraan.update");
  const branch = await targetBranch(user.id, form.get("branchId"));
  if (!branch) return fail("Cabang tidak ditemukan atau tidak boleh Anda atur.");

  const [accounts, current] = await Promise.all([
    prisma.account.findMany({ select: { id: true, code: true, isGroup: true, active: true } }),
    prisma.accountMapping.findMany({ where: { branchId: branch.id } }),
  ]);
  const byCode = new Map(accounts.map((a) => [a.code.toLowerCase(), a]));
  const before = new Map(current.map((m) => [m.key, m.accountId]));

  // validasi semua baris dulu, baru tulis; kunci yang tidak ada di formulir (tab lain) tidak disentuh
  const ops: Prisma.PrismaPromise<unknown>[] = [];
  for (const { key, label, group } of ACCOUNT_KEYS) {
    if (!form.has(`k_${key}`)) continue;
    const raw = String(form.get(`k_${key}`) ?? "").trim();
    const old = before.get(key) ?? null;
    const name = `${group}, ${label} (${key})`;

    if (!raw) {
      if (old !== null) ops.push(prisma.accountMapping.deleteMany({ where: { branchId: branch.id, key } }));
      continue;
    }
    const a = byCode.get(raw.toLowerCase());
    if (!a) return fail(`${name}: akun "${raw}" tidak ditemukan.`);
    if (a.isGroup) return fail(`${name}: akun "${raw}" adalah perkiraan header, pilih perkiraan detail.`);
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
  return { ok: true, message: `Tersimpan untuk ${branch.name} (${ops.length} baris berubah).` };
}

/** Copy Setting: salin akun terpilih dari cabang lain. Akun yang sudah nonaktif di daftar akun tidak ikut. */
export async function copyFrom(_prev: Result, form: FormData): Promise<Result> {
  const { user } = await requirePermission("perkiraan.update");
  const branch = await targetBranch(user.id, form.get("branchId"));
  if (!branch) return fail("Cabang tidak ditemukan atau tidak boleh Anda atur.");
  const source = await targetBranch(user.id, form.get("from"));
  if (!source || source.id === branch.id) return fail("Pilih cabang asal.");
  const all = form.get("mode") === "semua";
  const count = await prisma.$transaction(async (tx) => {
    const [from, own] = await Promise.all([
      tx.accountMapping.findMany({ where: { branchId: source.id, account: { active: true, isGroup: false } } }),
      tx.accountMapping.findMany({ where: { branchId: branch.id } }),
    ]);
    const before = new Map(own.map((m) => [m.key, m.accountId]));
    const rows = from.filter((m) => (all ? before.get(m.key) !== m.accountId : !before.has(m.key)));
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
    message: count ? `${count} akun disalin dari ${source.name} ke ${branch.name}.` : "Tidak ada yang perlu disalin.",
  };
}
