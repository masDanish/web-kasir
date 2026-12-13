import type { Prisma } from "@/generated/prisma/client";

type Angka = Prisma.Decimal | number;

/** Uang: 1.250.000 atau 1.250.000,5 */
export const rp = (v: Angka) =>
  Number(v).toLocaleString("id-ID", { minimumFractionDigits: 0, maximumFractionDigits: 2 });

// Spasi di dalam tanggal tidak boleh terputus, supaya tidak terbelah dua baris di kolom tabel yang sempit.
export const tanggal = (at: Date, timeZone: string) =>
  new Intl.DateTimeFormat("id-ID", { timeZone, dateStyle: "medium" }).format(at).replace(/ /g, " ");

export const waktu = (at: Date, timeZone: string) =>
  `${tanggal(at, timeZone)}, ${new Intl.DateTimeFormat("id-ID", { timeZone, timeStyle: "short" }).format(at)}`;

export const selisihText = (v: Prisma.Decimal) =>
  v.isZero() ? "Pas" : v.isPositive() ? `Lebih ${rp(v)}` : `Kurang ${rp(v.abs())}`;
