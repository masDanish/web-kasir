"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import { checkPostableAccount } from "@/lib/accounting/account-check";
import { requirePermission } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";

const fail = (message: string): Result => ({ ok: false, message });
const errCode = (e: unknown) => (e as { code?: string }).code;

export async function submit(_prev: Result, form: FormData): Promise<Result> {
  const intent = String(form.get("intent") ?? "");
  const id = Number(form.get("id")) || 0;

  if (intent === "save") {
    await requirePermission(id ? "bank.update" : "bank.create");

    const name = String(form.get("name") ?? "").trim();
    if (!name) return fail("Nama wajib diisi.");
    if (name.length > 60) return fail("Nama maksimal 60 karakter.");
    const debitAccountId = Number(form.get("debitAccountId")) || null;
    const creditAccountId = Number(form.get("creditAccountId")) || null;

    const current = id ? await prisma.bank.findUnique({ where: { id } }) : null;
    if (id && !current) return fail("Data tidak ditemukan.");

    const badDebit = await checkPostableAccount(debitAccountId, current?.debitAccountId, "Akun kartu debit");
    if (badDebit) return fail(badDebit);
    const badCredit = await checkPostableAccount(creditAccountId, current?.creditAccountId, "Akun kartu kredit");
    if (badCredit) return fail(badCredit);

    const dup = await prisma.bank.findFirst({
      where: { name: { equals: name, mode: "insensitive" }, id: { not: id } },
    });
    if (dup) return fail(`Bank "${name}" sudah ada.`);

    const data = { name, debitAccountId, creditAccountId };
    try {
      if (id) await prisma.bank.update({ where: { id }, data });
      else await prisma.bank.create({ data });
    } catch (e) {
      if (errCode(e) === "P2002") return fail(`Bank "${name}" sudah ada.`);
      throw e;
    }
    revalidatePath("/bank");
    return { ok: true, message: id ? "Perubahan disimpan." : "Tersimpan." };
  }

  if (intent === "toggle") {
    await requirePermission("bank.update");
    const row = await prisma.bank.findUnique({ where: { id } });
    if (!row) return fail("Data tidak ditemukan.");
    await prisma.bank.update({ where: { id }, data: { active: !row.active } });
    revalidatePath("/bank");
    return { ok: true, message: row.active ? "Dinonaktifkan." : "Diaktifkan." };
  }

  if (intent === "delete") {
    await requirePermission("bank.delete");
    if (!(await prisma.bank.findUnique({ where: { id } }))) return fail("Data tidak ditemukan.");
    const used = await prisma.payment.count({ where: { bankId: id } });
    if (used > 0) return fail(`Tidak bisa dihapus: dipakai ${used} pembayaran. Nonaktifkan saja.`);
    try {
      await prisma.bank.delete({ where: { id } });
    } catch (e) {
      if (errCode(e) === "P2003") return fail("Tidak bisa dihapus: sudah dipakai. Nonaktifkan saja.");
      throw e;
    }
    revalidatePath("/bank");
    return { ok: true, message: "Dihapus." };
  }

  return fail("Perintah tidak dikenal.");
}
