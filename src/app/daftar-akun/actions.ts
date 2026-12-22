"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import { accountUsage, AccountError, saveAccount } from "@/lib/accounting/account-form";
import { requirePermission } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";

const fail = (message: string): Result => ({ ok: false, message });
const errCode = (e: unknown) => (e as { code?: string }).code;

export async function submit(_prev: Result, form: FormData): Promise<Result> {
  const intent = String(form.get("intent") ?? "");
  const id = Number(form.get("id")) || 0;

  if (intent === "save") {
    await requirePermission(id ? "akun.update" : "akun.create");
    try {
      const r = await prisma.$transaction((tx) =>
        saveAccount(tx, {
          id: id || null,
          header: form.get("header") === "1",
          type: String(form.get("type") ?? ""),
          parentId: Number(form.get("parentId")) || null,
          codeRest: String(form.get("codeRest") ?? ""),
          name: String(form.get("name") ?? ""),
          isCashBank: form.get("isCashBank") === "on",
        }),
      );
      revalidatePath("/daftar-akun");
      return { ok: true, message: id ? "Perubahan disimpan." : `Perkiraan ${r.code} tersimpan.` };
    } catch (e) {
      if (e instanceof AccountError) return fail(e.message);
      if (errCode(e) === "P2002") return fail("Kode perkiraan sudah dipakai.");
      throw e;
    }
  }
  if (intent === "toggle") {
    await requirePermission("akun.update");
    const row = await prisma.account.findUnique({ where: { id } });
    if (!row) return fail("Data tidak ditemukan.");
    if (row.active) {
      const activeChildren = await prisma.account.count({ where: { parentId: id, active: true } });
      if (activeChildren > 0) return fail(`Nonaktifkan dulu ${activeChildren} akun anak yang masih aktif.`);
      const [mappings, banks, emoney] = await Promise.all([
        prisma.accountMapping.count({ where: { accountId: id } }),
        prisma.bank.count({ where: { OR: [{ debitAccountId: id }, { creditAccountId: id }] } }),
        prisma.eMoneyProduct.count({ where: { accountId: id } }),
      ]);
      if (mappings + banks + emoney > 0) {
        return fail("Tidak bisa dinonaktifkan: dipakai di Setting Perkiraan, Bank, atau E-Money.");
      }
    }
    await prisma.account.update({ where: { id }, data: { active: !row.active } });
    revalidatePath("/daftar-akun");
    return { ok: true, message: row.active ? "Dinonaktifkan." : "Diaktifkan." };
  }

  if (intent === "delete") {
    await requirePermission("akun.delete");
    if (!(await prisma.account.findUnique({ where: { id } }))) return fail("Data tidak ditemukan.");
    const [children, used] = await Promise.all([
      prisma.account.count({ where: { parentId: id } }),
      accountUsage(prisma, id),
    ]);
    if (children + used > 0) {
      return fail(`Tidak bisa dihapus: punya ${children} akun anak dan dipakai ${used} kali. Nonaktifkan saja.`);
    }
    try {
      await prisma.account.delete({ where: { id } });
    } catch (e) {
      if (errCode(e) === "P2003") return fail("Tidak bisa dihapus: sudah dipakai. Nonaktifkan saja.");
      throw e;
    }
    revalidatePath("/daftar-akun");
    return { ok: true, message: "Dihapus." };
  }

  return fail("Perintah tidak dikenal.");
}
