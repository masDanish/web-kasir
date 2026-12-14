// Mengubah sel Excel menjadi nilai yang sah untuk satu isian.
import { Prisma } from "../../generated/prisma/client";
import type { XCell } from "../xlsx/read";
import type { Field } from "./fields";

const D = Prisma.Decimal;
export type Read = { value: string; rounded?: boolean } | { error: string };

/** Angka yang diketik sebagai teks. Bentuk yang bisa dibaca dua cara (12.500) ditolak, bukan ditebak. */
function plainText(raw: string): string | null {
  const s = raw.replace(/^rp\.?\s*/i, "").replace(/\s/g, "");
  if (/^\d+$/.test(s)) return s;
  if (/^\d+,\d+$/.test(s) && !/^\d{1,3},\d{3}$/.test(s)) return s.replace(",", ".");
  if (/^\d+\.\d+$/.test(s) && !/^\d{1,3}\.\d{3}$/.test(s)) return s;
  if (/^\d{1,3}(\.\d{3})+,\d+$/.test(s)) return s.replace(/\./g, "").replace(",", ".");
  if (/^\d{1,3}(\.\d{3}){2,}$/.test(s)) return s.replace(/\./g, "");
  return null;
}

/** Nilai kosong berarti selnya kosong. */
export function readCell(field: Field, cell: XCell | undefined): Read {
  const raw = cell?.value.trim() ?? "";
  if (cell?.kind === "error") return { error: "berisi galat Excel" };
  if (!cell || !raw) return { value: "" };

  if (field.type === "text") {
    // Excel hanya menyimpan 15 angka; selebihnya sudah berubah menjadi nol sebelum sampai ke sini
    if (cell.kind === "number" && raw.replace(/\D/g, "").length > 15)
      return { error: "terlalu panjang untuk angka Excel. Ubah format selnya menjadi Teks lalu ketik ulang" };
    if (field.max && raw.length > field.max) return { error: `maksimal ${field.max} karakter` };
    return { value: raw };
  }

  if (raw.startsWith("-")) return { error: "tidak boleh minus" };
  const plain = cell.kind === "number" ? raw : plainText(raw);
  if (plain === null) return { error: "bukan angka yang jelas. Tulis tanpa pemisah ribuan, misalnya 12500" };
  const n = new D(plain);
  if (field.type === "days") {
    if (!n.isInteger() || n.gt(3650)) return { error: "harus hari bulat, 0 sampai 3650" };
    return { value: n.toFixed() };
  }
  if (field.type === "money") {
    const money = n.toDecimalPlaces(2, D.ROUND_HALF_UP);
    if (money.gte("1e16")) return { error: "terlalu besar" };
    return { value: money.toFixed(), rounded: !money.eq(n) };
  }
  if (n.decimalPlaces() > 4) return { error: "maksimal 4 angka desimal" };
  if (n.gte("1e10")) return { error: "terlalu besar" };
  return { value: n.toFixed() };
}
