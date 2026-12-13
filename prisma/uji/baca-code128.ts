// Pembaca Code 128 untuk uji: menerima satu baris titik (true = hitam) seperti yang dilihat pemindai, bukan data dari pembuatnya.
// Tabelnya ditulis sebagai susunan 11 modul hitam putih dan memakai cara baca yang berbeda dari src/lib/label/code128.ts.

const BIT = (
  "11011001100 11001101100 11001100110 10010011000 10010001100 10001001100 10011001000 10011000100 10001100100 11001001000 " +
  "11001000100 11000100100 10110011100 10011011100 10011001110 10111001100 10011101100 10011100110 11001110010 11001011100 " +
  "11001001110 11011100100 11001110100 11101101110 11101001100 11100101100 11100100110 11101100100 11100110100 11100110010 " +
  "11011011000 11011000110 11000110110 10100011000 10001011000 10001000110 10110001000 10001101000 10001100010 11010001000 " +
  "11000101000 11000100010 10110111000 10110001110 10001101110 10111011000 10111000110 10001110110 11101110110 11010001110 " +
  "11000101110 11011101000 11011100010 11011101110 11101011000 11101000110 11100010110 11101101000 11101100010 11100011010 " +
  "11101111010 11001000010 11110001010 10100110000 10100001100 10010110000 10010000110 10000101100 10000100110 10110010000 " +
  "10110000100 10011010000 10011000010 10000110100 10000110010 11000010010 11001010000 11110111010 11000010100 10001111010 " +
  "10100111100 10010111100 10010011110 10111100100 10011110100 10011110010 11110100100 11110010100 11110010010 11011011110 " +
  "11011110110 11110110110 10101111000 10100011110 10001011110 10111101000 10111100010 11110101000 11110100010 10111011110 " +
  "10111101110 11101011110 11110101110 11010000100 11010010000 11010011100"
).split(" ");
const AKHIR = "1100011101011";

/** Isi barcode, atau null bila tidak terbaca, angka pemeriksanya salah, atau tepinya kurang lebar. */
export function bacaCode128(titik: boolean[]): string | null {
  const awal = titik.indexOf(true);
  const akhir = titik.lastIndexOf(true);
  if (awal < 0) return null;
  // barcode selalu diawali garis 2 modul dan diakhiri garis 2 modul
  let lebar = 0;
  while (titik[awal + lebar]) lebar++;
  const kira = lebar / 2;
  const total = Math.round((akhir - awal + 1) / kira);
  if (total < 13 + 33 || (total - 13) % 11 !== 0) return null;
  const modul = (akhir - awal + 1) / total;
  if (awal < 10 * modul - 1 || titik.length - 1 - akhir < 10 * modul - 1) return null;
  let bit = "";
  for (let i = 0; i < total; i++) bit += titik[Math.floor(awal + (i + 0.5) * modul)] ? "1" : "0";
  if (bit.slice(-13) !== AKHIR) return null;
  const simbol: number[] = [];
  for (let i = 0; i < bit.length - 13; i += 11) simbol.push(BIT.indexOf(bit.slice(i, i + 11)));
  if (simbol.includes(-1)) return null;
  const pemeriksa = simbol.pop()!;
  let jumlah = simbol[0];
  for (let i = 1; i < simbol.length; i++) jumlah += i * simbol[i];
  if (jumlah % 103 !== pemeriksa) return null;
  let set = { 104: "B", 105: "C" }[simbol[0]];
  if (!set) return null;
  let isi = "";
  for (const v of simbol.slice(1)) {
    if (set === "C" && v < 100) isi += String(v).padStart(2, "0");
    else if (set === "C" && v === 100) set = "B";
    else if (set === "B" && v < 95) isi += String.fromCharCode(v + 32);
    else if (set === "B" && v === 99) set = "C";
    else return null;
  }
  return isi;
}
