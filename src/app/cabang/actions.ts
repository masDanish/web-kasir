"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import { requirePermission } from "@/lib/core/auth";
import { BranchError, createBranch, setBranchActive, updateBranch } from "@/lib/core/branch";
import { prisma } from "@/lib/core/prisma";

const fail = (message: string): Result => ({ ok: false, message });
const text = (form: FormData, key: string) => String(form.get(key) ?? "");

/** Galat aturan menjadi pesan; bentrok kode yang disimpan bersamaan juga. Galat lain diteruskan. */
async function guard(run: () => Promise<Result>): Promise<Result> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof BranchError) return fail(e.message);
    if ((e as { code?: string }).code === "P2002") return fail("Kode cabang atau gudang sudah dipakai.");
    throw e;
  }
}

// Daftar cabang muncul di halaman pilih cabang dan menu pengguna; halaman tersimpan di browser harus dibuang.
const refresh = () => revalidatePath("/", "layout");

export async function submit(_prev: Result, form: FormData): Promise<Result> {
  const intent = text(form, "intent");
  const id = Number(form.get("id")) || 0;

  if (intent === "save" && !id) {
    const { user, branch } = await requirePermission("cabang.create");
    return guard(async () => {
      // hanya cabang yang boleh dibuka pengguna ini
      const from = await prisma.userBranch.findFirst({
        where: { userId: user.id, branchId: Number(form.get("copyFrom")) || branch.id },
        select: { branch: { select: { id: true, name: true } } },
      });
      if (!from) throw new BranchError("Cabang asal salinan tidak ditemukan.");
      const made = await prisma.$transaction((tx) =>
        createBranch(
          tx,
          {
            code: text(form, "code"),
            name: text(form, "name"),
            timezone: text(form, "timezone"),
            warehouseCode: text(form, "warehouseCode"),
            warehouseName: text(form, "warehouseName"),
          },
          { userId: user.id, from: from.branch.id },
        ),
      );
      refresh();
      return {
        ok: true,
        message: `Cabang ${made.branch.code} dibuat. ${made.mappings} Setting Perkiraan dan ${made.formats} format nomor disalin dari ${from.branch.name}.`,
      };
    });
  }

  if (intent === "save") {
    await requirePermission("cabang.update");
    return guard(async () => {
      await prisma.$transaction((tx) =>
        updateBranch(tx, id, { name: text(form, "name"), timezone: text(form, "timezone") }),
      );
      refresh();
      return { ok: true, message: "Perubahan disimpan." };
    });
  }

  if (intent === "toggle") {
    const { branch } = await requirePermission("cabang.update");
    return guard(async () => {
      const row = await prisma.$transaction(async (tx) => {
        const now = await tx.branch.findUnique({ where: { id } });
        if (!now) throw new BranchError("Cabang tidak ditemukan.");
        return setBranchActive(tx, id, !now.active, branch.id);
      });
      refresh();
      return { ok: true, message: row.active ? "Diaktifkan." : "Dinonaktifkan." };
    });
  }

  return fail("Perintah tidak dikenal.");
}
