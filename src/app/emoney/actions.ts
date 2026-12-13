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
    await requirePermission(id ? "emoney.update" : "emoney.create");

    const name = String(form.get("name") ?? "").trim();
    if (!name) return fail("Nama wajib diisi.");
    if (name.length > 60) return fail("Nama maksimal 60 karakter.");
    const accountId = Number(form.get("accountId")) || null;

    const current = id ? await prisma.eMoneyProduct.findUnique({ where: { id } }) : null;
    if (id && !current) return fail("Data tidak ditemukan.");

    const bad = await checkPostableAccount(accountId, current?.accountId, "Akun");
    if (bad) return fail(bad);

    const dup = await prisma.eMoneyProduct.findFirst({
      where: { name: { equals: name, mode: "insensitive" }, id: { not: id } },
    });
    if (dup) return fail(`E-Money "${name}" sudah ada.`);

    const data = { name, accountId };
    try {
      if (id) await prisma.eMoneyProduct.update({ where: { id }, data });
      else await prisma.eMoneyProduct.create({ data });
    } catch (e) {
      if (errCode(e) === "P2002") return fail(`E-Money "${name}" sudah ada.`);
      throw e;
    }
    revalidatePath("/emoney");
    return { ok: true, message: id ? "Perubahan disimpan." : "Tersimpan." };
  }

  if (intent === "toggle") {
    await requirePermission("emoney.update");
    const row = await prisma.eMoneyProduct.findUnique({ where: { id } });
    if (!row) return fail("Data tidak ditemukan.");
    await prisma.eMoneyProduct.update({ where: { id }, data: { active: !row.active } });
    revalidatePath("/emoney");
    return { ok: true, message: row.active ? "Dinonaktifkan." : "Diaktifkan." };
  }

  if (intent === "delete") {
    await requirePermission("emoney.delete");
    if (!(await prisma.eMoneyProduct.findUnique({ where: { id } }))) return fail("Data tidak ditemukan.");
    const used = await prisma.payment.count({ where: { eMoneyId: id } });
    if (used > 0) return fail(`Tidak bisa dihapus: dipakai ${used} pembayaran. Nonaktifkan saja.`);
    try {
      await prisma.eMoneyProduct.delete({ where: { id } });
    } catch (e) {
      if (errCode(e) === "P2003") return fail("Tidak bisa dihapus: sudah dipakai. Nonaktifkan saja.");
      throw e;
    }
    revalidatePath("/emoney");
    return { ok: true, message: "Dihapus." };
  }

  return fail("Perintah tidak dikenal.");
}
