// Jam tiruan dan angka acak berbenih untuk prisma/data-transaksi.ts.
// Date diganti hanya di proses skrip itu, supaya nota, shift, dan jurnal contoh bertanggal wajar.
export const Asli = globalThis.Date;
let geser = 0; // selisih jam tiruan dengan jam sungguhan
export const kini = () => Asli.now() + geser;

class Tiruan extends Asli {
  constructor(...a: unknown[]) {
    if (a.length) super(...(a as [number]));
    else super(kini());
  }
  static now() {
    return kini();
  }
  static [Symbol.hasInstance](x: unknown) {
    return Object.prototype.toString.call(x) === "[object Date]";
  }
}
/** Mulai meniru jam sejak waktu ini. */
export const mulaiJam = (t: number) => {
  geser = t - Asli.now();
  globalThis.Date = Tiruan as unknown as DateConstructor;
};
/** Majukan jam ke waktu ini; jam tidak pernah mundur. */
export const jam = (t: number) => {
  geser = Math.max(t, kini() + 1) - Asli.now();
};
export const jamSungguhan = () => {
  geser = 0;
};

let benih = 20261217;
export const acak = () => {
  benih = (benih + 0x6d2b79f5) | 0;
  let t = Math.imul(benih ^ (benih >>> 15), 1 | benih);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
export const antara = (a: number, b: number) => a + Math.floor(acak() * (b - a + 1));
export const pilih = <T>(l: readonly T[]): T => l[Math.floor(acak() * l.length)];
export const peluang = (p: number) => acak() < p;
export const campur = <T>(l: readonly T[]): T[] =>
  l
    .map((x) => [acak(), x] as const)
    .sort((a, b) => a[0] - b[0])
    .map(([, x]) => x);
