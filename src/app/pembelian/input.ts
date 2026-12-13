import { senText, toSen } from "../kasir/money";

/**
 * Baca ketikan jumlah menjadi teks untuk server: "2", "1,5", atau "1.5".
 * "1.000" ditolak karena bisa berarti seribu atau satu.
 */
export function readQty(text: string): string | null {
  const t = text.trim();
  if (!/^\d{1,9}([.,]\d{1,4})?$/.test(t) || /^\d+\.\d{3}$/.test(t)) return null;
  const v = t.replace(",", ".");
  return /[1-9]/.test(v) ? v : null;
}

/** Ketikan uang menjadi teks untuk server; kosong = 0. null bila tidak bisa dibaca. */
export function readPrice(text: string): string | null {
  const sen = text.trim() === "" ? 0 : toSen(text);
  return sen === null ? null : senText(sen);
}

/** "12500.00" menjadi "12500", "12500.50" menjadi "12500,5", supaya enak diubah. */
export const editable = (v: string) =>
  v
    .replace(/\.?0+$/, (m) => (m.startsWith(".") ? "" : m))
    .replace(/(\.\d)0$/, "$1")
    .replace(".", ",");
export const rupiah = (v: string | undefined) =>
  v === undefined ? "…" : Number(v).toLocaleString("id-ID", { maximumFractionDigits: 2 });
