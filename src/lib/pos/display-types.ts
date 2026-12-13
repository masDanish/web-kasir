// Daftar tipe customer display. Berlaku untuk semua cabang, disimpan di Setting; tiap cabang memilih satu di Pengaturan Kasir.
import { randomUUID } from "node:crypto";
import type { Prisma } from "../../generated/prisma/client";
import { COLS, DEFAULT_DISPLAY, ROWS, type DisplayType } from "./display-layout";
import { advisoryLock } from "../core/lock";
import { PosError } from "./pos-pricing";

type Tx = Prisma.TransactionClient;
const KEY = "display-types";
const MAX_TYPES = 50;

export function parseDisplayType(raw: Record<string, unknown>): Omit<DisplayType, "id"> {
  const str = (v: unknown) => (typeof v === "string" ? v.replace(/\r\n?/g, "\n").trim() : "");
  const int = (v: unknown, label: string, { min, max }: { min: number; max: number }) => {
    const n = /^\d{1,3}$/.test(str(v)) ? Number(str(v)) : NaN;
    if (!(n >= min && n <= max)) throw new PosError(`${label} harus ${min} sampai ${max}.`);
    return n;
  };
  const name = str(raw.name);
  if (!name || name.length > 60) throw new PosError("Nama tipe wajib diisi, maksimal 60 huruf.");
  const rows = int(raw.rows, "Jumlah baris", ROWS);
  const cols = int(raw.cols, "Karakter per baris", COLS);
  const text = (v: unknown, label: string, maxLines: number) => {
    const lines = str(v)
      .split("\n")
      .map((t) => t.trim());
    if (lines.length > maxLines) throw new PosError(`${label} maksimal ${maxLines} baris untuk tipe ini.`);
    if (lines.some((t) => t.length > cols)) throw new PosError(`${label}: satu baris maksimal ${cols} karakter.`);
    return lines.join("\n");
  };
  // dua baris dipakai total dan kembalian; tampilan 2 baris tidak punya tempat untuk ucapan
  return {
    name,
    rows,
    cols,
    welcome: text(raw.welcome, "Teks sambutan", rows),
    thanks: rows > 2 ? text(raw.thanks, "Teks terima kasih", rows - 2) : "",
  };
}

/** Tipe buatan pengguna, tanpa tipe bawaan. */
export async function listDisplayTypes(db: Tx): Promise<DisplayType[]> {
  const row = await db.setting.findUnique({ where: { key: KEY } });
  return (row?.value ?? []) as unknown as DisplayType[];
}

export async function findDisplayType(db: Tx, id: string): Promise<DisplayType> {
  return (await listDisplayTypes(db)).find((t) => t.id === id) ?? DEFAULT_DISPLAY;
}

async function write(tx: Tx, list: DisplayType[]) {
  const value = list as unknown as Prisma.InputJsonValue;
  await tx.setting.upsert({ where: { key: KEY }, update: { value }, create: { key: KEY, value } });
}

/** Tambah (id null) atau ubah. Dikunci supaya dua penyimpanan bersamaan tidak saling menimpa. */
export async function saveDisplayType(tx: Tx, id: string | null, data: Omit<DisplayType, "id">): Promise<DisplayType> {
  await advisoryLock(tx, KEY);
  const list = await listDisplayTypes(tx);
  if (id !== null && !list.some((t) => t.id === id)) throw new PosError("Tipe tidak ditemukan, mungkin sudah dihapus.");
  if ([DEFAULT_DISPLAY, ...list].some((t) => t.id !== (id ?? null) && t.name.toLowerCase() === data.name.toLowerCase()))
    throw new PosError("Nama tipe sudah dipakai.");
  if (id === null && list.length >= MAX_TYPES) throw new PosError(`Maksimal ${MAX_TYPES} tipe.`);
  const saved = { id: id ?? randomUUID(), ...data };
  await write(tx, id === null ? [...list, saved] : list.map((t) => (t.id === id ? saved : t)));
  return saved;
}

export async function deleteDisplayType(tx: Tx, id: string): Promise<void> {
  await advisoryLock(tx, KEY);
  const list = await listDisplayTypes(tx);
  if (!list.some((t) => t.id === id)) throw new PosError("Tipe tidak ditemukan, mungkin sudah dihapus.");
  const used = await tx.setting.findMany({ where: { key: { startsWith: "pos:" } } });
  if (used.some((s) => (s.value as { displayType?: string }).displayType === id))
    throw new PosError("Tipe ini sedang dipakai cabang. Ganti dulu di Pengaturan Kasir.");
  await write(
    tx,
    list.filter((t) => t.id !== id),
  );
}
