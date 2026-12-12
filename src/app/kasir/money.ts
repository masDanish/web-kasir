// Uang di layar kasir dihitung dalam sen (bilangan bulat), bukan pecahan. Server tetap menghitung ulang.

/**
 * Baca ketikan kasir menjadi sen. Diterima: 100000, 100.000 (titik ribuan), 100.000,50, 100000,5, dan 100000.50.
 * null = tidak bisa dibaca.
 */
export function toSen(text: string): number | null {
  const t = text.trim();
  let m = /^(\d{1,3}(?:\.\d{3})+|\d{1,13})(?:,(\d{1,2}))?$/.exec(t);
  if (!m) m = /^(\d{1,13})\.(\d{1,2})$/.exec(t);
  if (!m) return null;
  const whole = m[1].replace(/\./g, "");
  if (whole.length > 13) return null;
  return Number(whole) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
}

/** Sen menjadi teks untuk server, contoh "100000.50". */
export const senText = (sen: number) => `${Math.trunc(sen / 100)}.${String(sen % 100).padStart(2, "0")}`;

/** Sen untuk ditampilkan, contoh "100.000,5". */
export const senView = (sen: number) => (sen / 100).toLocaleString("id-ID", { maximumFractionDigits: 2 });

/** Saran uang tunai: pas, lalu pembulatan ke atas ke pecahan yang lazim. */
export function cashHints(sen: number): number[] {
  if (sen <= 0) return [];
  const up = [1_000, 5_000, 10_000, 20_000, 50_000, 100_000].map((n) => Math.ceil(sen / (n * 100)) * n * 100);
  return [...new Set([sen, ...up])].sort((a, b) => a - b).slice(0, 5);
}
