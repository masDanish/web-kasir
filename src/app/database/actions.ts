"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import { CLEAN_MODES, CLEAN_WORD, cleanDatabase, type CleanMode } from "@/lib/backup/clean";
import { createDatabase, removeDatabase, switchDatabase } from "@/lib/backup/databases";
import { BackupError } from "@/lib/backup/pg";
import { dangerous } from "../backup/guard";

const text = (form: FormData, key: string) => String(form.get(key) ?? "").trim();

export async function addDatabase(_prev: Result, form: FormData): Promise<Result> {
  const result = await dangerous(form, async (user) => {
    const input = {
      label: text(form, "label"),
      branchCode: text(form, "branchCode").toUpperCase(),
      branchName: text(form, "branchName"),
      warehouseCode: text(form, "warehouseCode").toUpperCase(),
      warehouseName: text(form, "warehouseName"),
    };
    const { label, branchCode, branchName, warehouseCode, warehouseName } = input;
    for (const [what, value, max] of [
      ["Nama database", label, 40],
      ["Nama cabang", branchName, 100],
      ["Nama gudang", warehouseName, 100],
    ] as const)
      if (!value || value.length > max) throw new BackupError(`${what} wajib diisi, maksimal ${max} karakter.`);
    if (![branchCode, warehouseCode].every((c) => /^[A-Z0-9]{1,10}$/.test(c)))
      throw new BackupError("Kode cabang dan gudang 1 sampai 10 huruf atau angka, tanpa spasi.");
    await createDatabase(user, input);
    return `Database ${label} siap. Tekan Pakai untuk mulai memakainya.`;
  });
  revalidatePath("/database");
  return result;
}

export async function dropDatabase(_prev: Result, form: FormData): Promise<Result> {
  const result = await dangerous(form, async (user) => {
    await removeDatabase(user.username, text(form, "name"), text(form, "typed"));
    return "Database dihapus. Isinya sudah dibackup lebih dulu.";
  });
  revalidatePath("/database");
  return result;
}

/** Sesudah berhasil semua sesi sudah dihapus. Layar mengarahkan ke halaman masuk. */
export async function activateDatabase(_prev: Result, form: FormData): Promise<Result> {
  return dangerous(form, async (user) => {
    await switchDatabase(user.username, text(form, "name"), text(form, "typed"));
    return `Aplikasi sekarang memakai database ${text(form, "typed")}.`;
  });
}

/** Kosongkan transaksi. Data yang dipakai sekarang tidak dihapus, hanya diganti salinannya yang sudah kosong. */
export async function emptyDatabase(_prev: Result, form: FormData): Promise<Result> {
  return dangerous(form, async (user) => {
    const mode = text(form, "name");
    if (!Object.hasOwn(CLEAN_MODES, mode)) throw new BackupError("Pilihan tidak dikenal.");
    if (text(form, "typed") !== CLEAN_WORD) throw new BackupError("Ketikan konfirmasi tidak sama.");
    return (await cleanDatabase(user, mode as CleanMode)).summary;
  });
}
