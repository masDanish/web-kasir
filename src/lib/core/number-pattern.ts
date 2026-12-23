// Potongan format nomor transaksi. Murni, dipakai di server dan browser.
export const NUMBER_PIECES = [
  { token: "[CNT]", label: "Nomor urut" },
  { token: "[DEPT]", label: "Kode cabang" },
  { token: "[BLNTHN]", label: "Bulan dan tahun (1226)" },
  { token: "[BLN]", label: "Bulan (12)" },
  { token: "[THN]", label: "Tahun (2026)" },
];
/** Banyaknya kotak format di layar, sama dengan Setting Nomor iPOS. */
export const PIECE_COUNT = 7;

/** Pola menjadi tepat tujuh potongan; pola lama yang lebih panjang disatukan di kotak terakhir. */
export function splitPattern(pattern: string): string[] {
  const all = pattern.split(/(\[(?:CNT|DEPT|BLNTHN|BLN|THN)\])/).filter(Boolean);
  const head = all.slice(0, PIECE_COUNT - 1);
  const rest = all.slice(PIECE_COUNT - 1).join("");
  return [...head, rest, ...Array<string>(PIECE_COUNT).fill("")].slice(0, PIECE_COUNT);
}
