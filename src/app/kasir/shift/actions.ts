"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Result } from "@/components/action-form";
import { requirePermission } from "@/lib/core/auth";
import { PosError } from "@/lib/pos/pos-pricing";
import { prisma } from "@/lib/core/prisma";
import { addDrawerEntry, closeShift, openShift, readMoney } from "@/lib/pos/shift";

const text = (form: FormData, name: string, max: number) =>
  String(form.get(name) ?? "")
    .trim()
    .slice(0, max) || null;

export async function submit(_prev: Result, form: FormData): Promise<Result> {
  const { user, branch } = await requirePermission("kasir.create");
  const who = { branchId: branch.id, userId: user.id };
  const intent = String(form.get("intent") ?? "");

  let message: string;
  let closedId: number | null = null;
  try {
    if (intent === "open") {
      const openingCash = readMoney(form.get("openingCash"), "Modal awal", { allowZero: true });
      await prisma.$transaction((tx) => openShift(tx, { ...who, openingCash }));
      message = "Shift dibuka.";
    } else if (intent === "drawer") {
      const kind = form.get("kind");
      if (kind !== "IN" && kind !== "OUT") throw new PosError("Pilih kas masuk atau kas keluar.");
      const amount = readMoney(form.get("amount"), "Jumlah kas");
      const note = text(form, "note", 200);
      if (!note) throw new PosError("Keterangan wajib diisi.");
      await prisma.$transaction((tx) =>
        addDrawerEntry(tx, { ...who, kind, amount, takenBy: text(form, "takenBy", 60), note }),
      );
      message = kind === "IN" ? "Kas masuk dicatat." : "Kas keluar dicatat.";
    } else if (intent === "close") {
      const closingCash = readMoney(form.get("closingCash"), "Uang fisik", { allowZero: true });
      const r = await prisma.$transaction((tx) =>
        closeShift(tx, { ...who, closingCash, note: text(form, "note", 200) }),
      );
      closedId = r.shift.id;
      message = "Shift ditutup.";
    } else {
      throw new PosError("Perintah tidak dikenal.");
    }
  } catch (e) {
    if (e instanceof PosError) return { ok: false, message: e.message };
    throw e;
  }

  revalidatePath("/kasir/shift");
  if (closedId !== null) redirect(`/kasir/shift/${closedId}`);
  return { ok: true, message };
}
