
"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Result } from "@/components/action-form";
import { Prisma } from "@/generated/prisma/client";
import { requirePermission } from "@/lib/auth";
import { idOrNull } from "@/lib/item";
import {
  JournalError,
  postJournal,
  reverseJournalById,
} from "@/lib/journal";
import { MAX_ROWS } from "@/lib/journal-view";
import { startOfLocalDay } from "@/lib/opening";
import { prisma } from "@/lib/prisma";

const D = Prisma.Decimal;
const fail = (message: string): Result => ({ ok: false, message });
const MONEY = /^\d{1,16}(\.\d{1,2})?$/;

export async function submit(
  _prev: Result,
  form: FormData,
): Promise<Result> {
  const intent = String(form.get("intent") ?? "");

  const { branch } = await requirePermission(
    intent === "reverse" ? "jurnal.delete" : "jurnal.create",
  );

  const cab = {
    id: branch.id,
    code: branch.code,
    timezone: branch.timezone,
  };

  // ---------- jurnal manual ----------
  if (intent === "create") {
    const date = startOfLocalDay(
      String(form.get("date") ?? "").trim(),
      branch.timezone,
    );

    if (!date) return fail("Tanggal tidak valid.");

    const note =
      String(form.get("note") ?? "").trim().slice(0, 200) || null;

    const rows: {
      code: string;
      debit: string;
      credit: string;
      n: number;
    }[] = [];

    for (let i = 0; i < MAX_ROWS; i++) {
      const code = String(form.get(`acc_${i}`) ?? "").trim();
      const debit = String(form.get(`debit_${i}`) ?? "").trim();
      const credit = String(form.get(`credit_${i}`) ?? "").trim();

      if (!code && !debit && !credit) continue;

      const n = i + 1;

      if (!code) {
        return fail(`Baris ${n}: akun belum diisi.`);
      }

      if (debit && !MONEY.test(debit)) {
        return fail(
          `Baris ${n}: debit harus angka 0 atau lebih (maks. 2 desimal).`,
        );
      }

      if (credit && !MONEY.test(credit)) {
        return fail(
          `Baris ${n}: kredit harus angka 0 atau lebih (maks. 2 desimal).`,
        );
      }

      const d = new D(debit || 0);
      const c = new D(credit || 0);

      if (d.gt(0) && c.gt(0)) {
        return fail(`Baris ${n}: isi debit atau kredit saja, tidak keduanya.`);
      }

      if (d.isZero() && c.isZero()) {
        return fail(`Baris ${n}: debit atau kredit harus lebih dari 0.`);
      }

      rows.push({
        code,
        debit: debit || "0",
        credit: credit || "0",
        n,
      });
    }

    if (rows.length < 2) {
      return fail("Jurnal minimal berisi dua baris.");
    }

    const accounts = await prisma.account.findMany({
      select: {
        id: true,
        code: true,
      },
    });

    const byCode = new Map(
      accounts.map((a) => [a.code.toLowerCase(), a.id]),
    );

    // Tipe baris mengikuti tipe lines milik postJournal().
    const lines: Parameters<typeof postJournal>[1]["lines"] = [];

    for (const r of rows) {
      const accountId = byCode.get(r.code.toLowerCase());

      if (!accountId) {
        return fail(`Baris ${r.n}: akun "${r.code}" tidak ditemukan.`);
      }

      lines.push({
        accountId,
        debit: r.debit,
        credit: r.credit,
      });
    }

    let id: number;

    try {
      const res = await prisma.$transaction((tx) =>
        postJournal(tx, {
          branch: cab,
          date,
          refType: "MANUAL",
          refNo: null,
          note,
          lines,
        }),
      );

      if (!res.journal) {
        return fail("Jurnal kosong: semua nilai nol.");
      }

      id = res.journal.id;
    } catch (e) {
      if (e instanceof JournalError) {
        return fail(e.message);
      }

      throw e;
    }

    revalidatePath("/jurnal");
    redirect(`/jurnal/${id}`);
  }

  // ---------- jurnal pembalik (hanya jurnal manual) ----------
  if (intent === "reverse") {
    const id = idOrNull(form.get("id"));

    if (!id) {
      return fail("Jurnal tidak valid.");
    }

    const j = await prisma.journal.findFirst({
      where: {
        id,
        branchId: branch.id,
      },
      select: {
        refType: true,
      },
    });

    if (!j) {
      return fail("Jurnal tidak ditemukan.");
    }

    if (j.refType !== "MANUAL") {
      return fail(
        "Jurnal dari dokumen tidak dibalik di sini; batalkan (void) dokumen asalnya.",
      );
    }

    let newId: number;

    try {
      const res = await prisma.$transaction((tx) =>
        reverseJournalById(tx, {
          branch: cab,
          id,
          date: new Date(),
        }),
      );

      if (!res.journal) {
        return fail("Jurnal pembalik gagal dibuat.");
      }

      newId = res.journal.id;
    } catch (e) {
      if (e instanceof JournalError) {
        return fail(e.message);
      }

      throw e;
    }

    revalidatePath("/jurnal");
    revalidatePath(`/jurnal/${id}`);

    redirect(`/jurnal/${newId}`);
  }

  return fail("Perintah tidak dikenal.");
}
