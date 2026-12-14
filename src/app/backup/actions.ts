"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import { createBackup, deleteBackup } from "@/lib/backup/backup";
import { BackupError } from "@/lib/backup/pg";
import { restoreBackup } from "@/lib/backup/restore";
import { requirePermission } from "@/lib/core/auth";
import { dangerous, report } from "./guard";

const text = (form: FormData, key: string) => String(form.get(key) ?? "").trim();

export async function makeBackup(_prev: Result, form: FormData): Promise<Result> {
  const { user } = await requirePermission("backup.create");
  const note = text(form, "note");
  if (note.length > 100) return { ok: false, message: "Catatan maksimal 100 karakter." };
  const result = await report(async () => {
    await createBackup(user.username, note);
    return "Backup selesai dibuat.";
  });
  revalidatePath("/backup");
  return result;
}

export async function removeBackup(_prev: Result, form: FormData): Promise<Result> {
  const result = await dangerous(form, async (user) => {
    if (text(form, "typed") !== "HAPUS") throw new BackupError("Ketik HAPUS untuk melanjutkan.");
    await deleteBackup(user.username, text(form, "name"));
    return "Backup dihapus.";
  });
  revalidatePath("/backup");
  return result;
}

/** Sesudah berhasil semua sesi sudah dihapus. Layar mengarahkan ke halaman masuk, jadi halaman ini tidak dimuat ulang. */
export async function runRestore(_prev: Result, form: FormData): Promise<Result> {
  return dangerous(form, async (user) => {
    if (text(form, "typed") !== "RESTORE") throw new BackupError("Ketik RESTORE untuk melanjutkan.");
    const r = await restoreBackup(user.username, text(form, "name"));
    return `${r.rows.toLocaleString("id-ID")} baris di ${r.tables} tabel sudah kembali dan jumlahnya cocok dengan backup. Data sebelumnya tersimpan sebagai database lain dan sebagai backup.`;
  });
}
