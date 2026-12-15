import type { Prisma } from "@/generated/prisma/client";

// Angka ditulis dengan kata untuk cetakan dokumen: 1.250.000 -> "Satu juta dua ratus lima puluh ribu rupiah".
// Dihitung dari teks Decimal dan BigInt, tidak lewat float.

const SATUAN = ["", "satu", "dua", "tiga", "empat", "lima", "enam", "tujuh", "delapan", "sembilan"];
const TINGKAT = ["", "ribu", "juta", "miliar", "triliun", "kuadriliun", "kuintiliun"];

/** 1 sampai 999. */
function ratusan(n: number): string {
  const r = Math.floor(n / 100);
  const p = Math.floor((n % 100) / 10);
  const s = n % 10;
  const kata: string[] = [];
  if (r === 1) kata.push("seratus");
  else if (r > 1) kata.push(SATUAN[r], "ratus");
  if (p === 1) {
    if (s === 0) kata.push("sepuluh");
    else if (s === 1) kata.push("sebelas");
    else kata.push(SATUAN[s], "belas");
  } else {
    if (p > 1) kata.push(SATUAN[p], "puluh");
    if (s > 0) kata.push(SATUAN[s]);
  }
  return kata.join(" ");
}

/** Bilangan bulat tidak negatif, sebagai kata kecil semua. */
export function kataBilangan(n: bigint): string {
  if (n === BigInt(0)) return "nol";
  const kelompok: number[] = [];
  for (let x = n; x > BigInt(0); x /= BigInt(1000)) kelompok.push(Number(x % BigInt(1000)));
  if (kelompok.length > TINGKAT.length) throw new Error("Angka terlalu besar untuk ditulis dengan kata.");
  const kata: string[] = [];
  for (let i = kelompok.length - 1; i >= 0; i--) {
    const k = kelompok[i];
    if (k === 0) continue;
    // 1.000 dibaca "seribu", bukan "satu ribu"; 1.000.000 tetap "satu juta"
    if (i === 1 && k === 1) kata.push("seribu");
    else kata.push(ratusan(k), TINGKAT[i]);
  }
  return kata.filter(Boolean).join(" ");
}

/** Uang dengan kata, huruf pertama besar. Pecahan dibulatkan ke 2 angka dan dibaca sebagai sen. */
export function terbilang(value: Prisma.Decimal | string | number | bigint): string {
  const text = typeof value === "object" ? value.toFixed(2) : typeof value === "bigint" ? `${value}.00` : String(value);
  const m = /^(-)?(\d+)(?:\.(\d+))?$/.exec(text.trim());
  if (!m) throw new Error(`Bukan angka: ${text}`);
  let bulat = BigInt(m[2]);
  // pembulatan half-up ke 2 angka, sama dengan Decimal.toFixed
  const pecahan = (m[3] ?? "").padEnd(3, "0");
  let sen = Number(pecahan.slice(0, 2)) + (Number(pecahan[2]) >= 5 ? 1 : 0);
  if (sen === 100) {
    bulat += BigInt(1);
    sen = 0;
  }
  const negatif = m[1] === "-" && (bulat > BigInt(0) || sen > 0);
  let kalimat = `${kataBilangan(bulat)} rupiah`;
  if (sen > 0) kalimat += ` ${kataBilangan(BigInt(sen))} sen`;
  if (negatif) kalimat = `minus ${kalimat}`;
  return kalimat[0].toUpperCase() + kalimat.slice(1);
}
