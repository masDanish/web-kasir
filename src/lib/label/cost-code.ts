// Sandi harga pokok: tiap angka 0 sampai 9 diganti satu huruf, supaya harga pokok bisa ditulis di label tanpa diketahui pembeli.
import type { Prisma } from "../../generated/prisma/client";
import { LabelError } from "./label";

const KEY = "sandi";

/** Sepuluh huruf untuk angka 0 sampai 9. null = belum diatur. */
export async function readCostCode(db: Pick<Prisma.TransactionClient, "setting">): Promise<string | null> {
  const value = (await db.setting.findUnique({ where: { key: KEY } }))?.value;
  return typeof value === "string" && /^[A-Z]{10}$/.test(value) ? value : null;
}

export const saveCostCode = (db: Pick<Prisma.TransactionClient, "setting">, value: string) =>
  db.setting.upsert({ where: { key: KEY }, update: { value }, create: { key: KEY, value } });

/** Periksa isian. Satu huruf untuk satu angka, tidak boleh sama, karena sandi yang kembar tidak bisa dibaca lagi. */
export function parseCostCode(letters: string[]): string {
  const code = letters.map((l) => l.trim().toUpperCase());
  const bad = code.findIndex((l) => !/^[A-Z]$/.test(l));
  if (code.length !== 10 || bad >= 0) throw new LabelError(`Angka ${Math.max(bad, 0)}: isi satu huruf A sampai Z.`);
  const twin = code.findIndex((l, i) => code.indexOf(l) !== i);
  if (twin >= 0) throw new LabelError(`Huruf ${code[twin]} dipakai dua kali. Tiap angka harus punya huruf sendiri.`);
  return code.join("");
}

/** Harga pokok dalam sandi, dibulatkan ke rupiah. Harga pokok yang belum diisi tidak ditulis. */
export function encodeCost(code: string | null, cost: Prisma.Decimal): string | null {
  const text = cost.toFixed(0);
  return code === null || !/^[1-9]\d*$/.test(text) ? null : [...text].map((d) => code[Number(d)]).join("");
}
