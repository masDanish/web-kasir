import { refLabel } from "../stock/stock-card";

/** Jumlah baris maksimum pada form jurnal manual. */
export const MAX_ROWS = 40;

/** Nama jenis jurnal untuk tampilan. Akhiran "_SELISIH", "_KOMISI", dan "_VOID" dikenali. */
export function journalLabel(refType: string): string {
  if (refType === "MANUAL") return "Jurnal manual";
  if (refType === "MANUAL_VOID") return "Pembalik jurnal manual";
  if (refType.endsWith("_SELISIH")) return `Penyesuaian HPP (${journalLabel(refType.slice(0, -8)).toLowerCase()})`;
  if (refType.endsWith("_KOMISI")) return `Komisi sales (${journalLabel(refType.slice(0, -7)).toLowerCase()})`;
  if (refType.endsWith("_KOMISI_VOID"))
    return `Batal komisi sales (${journalLabel(refType.slice(0, -12)).toLowerCase()})`;
  if (refType === "OPENING") return "Saldo awal item";
  if (refType === "OPENING_VOID") return "Batal saldo awal item";
  return refLabel(refType);
}
