"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import { ACCOUNT_TYPES, type AccountTypeValue } from "@/lib/accounting/account-types";
import { requirePermission } from "@/lib/core/auth";
import { checkCode } from "@/lib/core/party";
import { prisma } from "@/lib/core/prisma";

const fail = (message: string): Result => ({ ok: false, message });
const errCode = (e: unknown) => (e as { code?: string }).code;

// berapa kali akun dipakai di jurnal, kas, bank, e-money, dan setting perkiraan
async function usageCount(id: number) {
  const counts = await Promise.all([
    prisma.journalLine.count({ where: { accountId: id } }),
    prisma.cashTransaction.count({ where: { accountId: id } }),
    prisma.cashTransactionLine.count({ where: { accountId: id } }),
    prisma.bank.count({ where: { OR: [{ debitAccountId: id }, { creditAccountId: id }] } }),
    prisma.eMoneyProduct.count({ where: { accountId: id } }),
    prisma.accountMapping.count({ where: { accountId: id } }),
    prisma.stockDocument.count({ where: { counterAccountId: id } }),
    prisma.document.count({
      where: { OR: [{ otherCostFromId: id }, { otherCostAccountId: id }, { taxAccountId: id }, { discountAccountId: id }] },
    }),
    prisma.payment.count({ where: { cashAccountId: id } }),
  ]);
  return counts.reduce((a, b) => a + b, 0);
}

export async function submit(_prev: Result, form: FormData): Promise<Result> {
  const intent = String(form.get("intent") ?? "");
  const id = Number(form.get("id")) || 0;

  if (intent === "save") {
    await requirePermission(id ? "akun.update" : "akun.create");

    const name = String(form.get("name") ?? "").trim();
    if (!name) return fail("Nama wajib diisi.");
    if (name.length > 100) return fail("Nama maksimal 100 karakter.");
    const type = String(form.get("type") ?? "") as AccountTypeValue;
    if (!ACCOUNT_TYPES.includes(type)) return fail("Tipe akun tidak valid.");
    const parentId = Number(form.get("parentId")) || null;
    const isGroup = form.get("isGroup") === "on";
    const isCashBank = form.get("isCashBank") === "on";
    if (isGroup && isCashBank) return fail("Akun induk tidak bisa ditandai kas/bank.");

    const current = id ? await prisma.account.findUnique({ where: { id } }) : null;
    if (id && !current) return fail("Data tidak ditemukan.");

    if (parentId !== null) {
      if (parentId === id) return fail("Akun tidak boleh menjadi induk dirinya sendiri.");
      const parent = await prisma.account.findUnique({ where: { id: parentId } });
      if (!parent) return fail("Induk tidak ditemukan.");
      if (!parent.isGroup) return fail("Induk harus akun yang ditandai sebagai akun induk.");
      if (!parent.active && parent.id !== current?.parentId) return fail("Induk yang dipilih nonaktif.");

      // telusuri ke atas: bila bertemu akun ini sendiri, berarti membentuk siklus
      if (id) {
        let cursor: number | null = parentId;
        const seen = new Set<number>();
        while (cursor !== null && !seen.has(cursor)) {
          if (cursor === id) return fail("Induk yang dipilih adalah turunan akun ini (membentuk siklus).");
          seen.add(cursor);
          const up: { parentId: number | null } | null = await prisma.account.findUnique({
            where: { id: cursor },
            select: { parentId: true },
          });
          cursor = up?.parentId ?? null;
        }
      }
    }

    if (current) {
      if (current.isGroup && !isGroup) {
        const children = await prisma.account.count({ where: { parentId: id } });
        if (children > 0) return fail(`Akun ini punya ${children} akun anak, harus tetap akun induk.`);
      }
      if (!current.isGroup && isGroup) {
        const used = await usageCount(id);
        if (used > 0) return fail("Akun ini sudah dipakai, tidak bisa dijadikan akun induk.");
      }
    }

    const data = { name, type, parentId, isGroup, isCashBank };
    if (id) {
      await prisma.account.update({ where: { id }, data }); // kode tidak diubah
    } else {
      const accCode = String(form.get("code") ?? "").trim();
      const bad = checkCode(accCode);
      if (bad) return fail(bad);
      const dup = await prisma.account.findFirst({
        where: { code: { equals: accCode, mode: "insensitive" } },
      });
      if (dup) return fail(`Kode "${accCode}" sudah dipakai.`);
      try {
        await prisma.account.create({ data: { code: accCode, ...data } });
      } catch (e) {
        if (errCode(e) === "P2002") return fail(`Kode "${accCode}" sudah dipakai.`);
        throw e;
      }
    }
    revalidatePath("/daftar-akun");
    return { ok: true, message: id ? "Perubahan disimpan." : "Tersimpan." };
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
    const [children, used] = await Promise.all([prisma.account.count({ where: { parentId: id } }), usageCount(id)]);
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
