// Pembuat barcode Code 128 (ISO/IEC 15417), tanpa library. Hasilnya lebar garis dan jarak dalam satuan modul.
// Memakai set B untuk huruf dan set C untuk deretan angka (dua angka per simbol), supaya barcode sependek mungkin.

/** Lebar 6 unsur (garis, jarak, garis, jarak, garis, jarak) tiap simbol 0 sampai 105, lalu simbol berhenti. */
export const PATTERNS = (
  "212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 " +
  "123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 " +
  "232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 " +
  "313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 " +
  "111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 " +
  "111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 " +
  "114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112"
).split(" ");

const START_B = 104;
const START_C = 105;
const TO_C = 99;
const TO_B = 100;
const STOP = 106;
export const QUIET = 10; // modul kosong di kiri dan kanan, batas minimum standar

/** Nomor simbol termasuk awal, angka pemeriksa, dan akhir. null = kosong atau ada karakter di luar ASCII cetak. */
export function code128Symbols(text: string): number[] | null {
  if (!/^[\x20-\x7E]{1,48}$/.test(text)) return null;
  const digitsAt = (i: number) => /^\d*/.exec(text.slice(i))![0].length;
  const out: number[] = [];
  let i = 0;
  const lead = digitsAt(0);
  let set: "B" | "C" = lead >= 4 || (lead === text.length && lead === 2) ? "C" : "B";
  out.push(set === "C" ? START_C : START_B);
  while (i < text.length) {
    const run = digitsAt(i);
    if (set === "C") {
      if (run >= 2) {
        out.push(Number(text.slice(i, i + 2)));
        i += 2;
      } else {
        out.push(TO_B);
        set = "B";
      }
    } else if (run % 2 === 0 && (run >= 6 || (run >= 4 && i + run === text.length))) {
      // jumlah ganjil: satu angka ditulis dengan set B dulu, lalu sisanya genap
      out.push(TO_C);
      set = "C";
    } else {
      out.push(text.charCodeAt(i) - 32);
      i++;
    }
  }
  out.push(out.reduce((s, v, n) => s + v * Math.max(n, 1), 0) % 103, STOP);
  return out;
}

/** Garis hitam: posisi dan lebar dalam modul, tanpa daerah kosong di tepi. */
export function code128(text: string): { modules: number; bars: { x: number; w: number }[] } | null {
  const symbols = code128Symbols(text);
  if (!symbols) return null;
  const bars: { x: number; w: number }[] = [];
  let x = 0;
  for (const s of symbols)
    [...PATTERNS[s]].forEach((c, i) => {
      const w = Number(c);
      if (i % 2 === 0) bars.push({ x, w });
      x += w;
    });
  return { modules: x, bars };
}
