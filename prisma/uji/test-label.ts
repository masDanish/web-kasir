// Uji barcode Code 128 dan label (Modul 10), murni tanpa database.   npx tsx prisma/uji/test-label.ts
// Barcode "dicetak" menjadi titik hitam putih sesuai kerapatan printer, lalu dibaca pembaca yang ditulis terpisah dari pembuatnya.
import { code128, code128Symbols, PATTERNS } from "../../src/lib/label/code128";
import {
  autoElements,
  barcodeIssue,
  fitBarcode,
  labelPages,
  LabelError,
  parseLabelSize,
  PARTS,
  PRESETS,
  type LabelItem,
} from "../../src/lib/label/label";
import { bacaCode128 } from "./baca-code128";

let gagal = 0;
const cek = (nama: string, ada: unknown, harus: unknown) => {
  const [a, b] = [JSON.stringify(ada), JSON.stringify(harus)];
  if (a === b) return console.log(`OK    ${nama}`);
  gagal++;
  console.log(`GAGAL ${nama}: ${a} (seharusnya ${b})`);
};
const tolak = (nama: string, fn: () => unknown, pesan: string) => {
  try {
    fn();
    cek(nama, "diterima", pesan);
  } catch (e) {
    cek(nama, e instanceof LabelError && e.message.includes(pesan) ? pesan : (e as Error).message, pesan);
  }
};

/** Satu baris titik printer, dengan tepi kosong selebar daerah kosong standar. */
function cetak(text: string, titikPerModul: number): boolean[] {
  const c = code128(text)!;
  const tepi = 10 * titikPerModul;
  const baris = new Array<boolean>(c.modules * titikPerModul + 2 * tepi).fill(false);
  for (const b of c.bars) baris.fill(true, tepi + b.x * titikPerModul, tepi + (b.x + b.w) * titikPerModul);
  return baris;
}

// ---- tabel simbol: sifat wajib menurut standar
cek("107 simbol, semuanya berbeda", new Set(PATTERNS).size, 107);
cek(
  "tiap simbol 11 modul dan garis hitamnya genap",
  PATTERNS.slice(0, 106).filter((p) => {
    const n = [...p].map(Number);
    return n.reduce((s, x) => s + x, 0) !== 11 || (n[0] + n[2] + n[4]) % 2 !== 0;
  }),
  [],
);
// contoh yang dihitung tangan: Start B, P J J 1 2 3 C, pemeriksa 55, Stop
cek("angka pemeriksa", code128Symbols("PJJ123C"), [104, 48, 42, 42, 17, 18, 19, 35, 55, 106]);
cek("angka genap memakai set C", code128Symbols("123456")!.slice(0, 4), [105, 12, 34, 56]);
cek("13 angka lebih pendek dari set B penuh", code128("8991234567890")!.modules, 11 * 10 + 13);
cek("karakter tak didukung ditolak", [code128("é"), code128(""), code128("a\n")], [null, null, null]);

// ---- cetak lalu baca
const contoh = [
  "A",
  "1",
  "12",
  "123",
  "BRG-001",
  "8991234567890",
  "ab12cd345678",
  "A123456B",
  "x1234",
  "99999",
  "~!@#",
  "12345678901234567890",
];
cek(
  "hasil baca sama dengan data",
  contoh.map((t) => bacaCode128(cetak(t, 2))),
  contoh,
);
let s = 5;
const acak = () => (s = (s * 48271) % 2147483647) / 2147483647;
const beda: string[] = [];
for (let i = 0; i < 5000; i++) {
  const n = 1 + Math.floor(acak() * 40);
  const angka = acak();
  const t = Array.from({ length: n }, () =>
    acak() < angka ? String(Math.floor(acak() * 10)) : String.fromCharCode(33 + Math.floor(acak() * 94)),
  ).join("");
  if (bacaCode128(cetak(t, 1 + (i % 3))) !== t) beda.push(t);
}
cek("5000 teks acak terbaca benar", beda, []);
const rusak = cetak("BRG-001", 2);
rusak.fill(true, 60, 66);
cek("barcode rusak tidak terbaca sebagai data lain", bacaCode128(rusak), null);

// ---- ukuran
for (const p of PRESETS) {
  cek(`contoh sah: ${p.name}`, parseLabelSize(p), p);
  for (const isi of ["8991234567890", "BRG-0001"]) {
    const fit = fitBarcode(isi, p.elements.barcode!.w, p.paper);
    cek(`${p.name}: ${isi} aman dibaca`, fit !== null && !fit.thin, true);
  }
}
const a4 = PRESETS[2];
for (const [w, h] of [
  [25, 10],
  [33, 15],
  [40, 20],
  [50, 30],
  [70, 37],
  [100, 50],
  [100, 150],
])
  for (const paper of ["ROLL", "SHEET"] as const) {
    const el = autoElements(w, h, paper);
    const luar = PARTS.filter(
      (x) => el[x] && (el[x].x + el[x].w > w + 0.01 || el[x].y + el[x].h > h + 0.01 || el[x].w <= 0),
    );
    if (luar.length) cek(`susun otomatis ${w}x${h} ${paper}`, luar, []);
  }
tolak("label melebihi kertas", () => parseLabelSize({ ...a4, columns: 4 }), "melebihi lebar kertas: butuh 280 mm");
tolak("baris melebihi kertas", () => parseLabelSize({ ...a4, rows: 9 }), "melebihi tinggi kertas");
tolak("isi keluar label", () => parseLabelSize({ ...a4, width: 40, pageWidth: 210 }), "keluar dari tepi label");
tolak("label tanpa isi", () => parseLabelSize({ ...a4, elements: {} }), "minimal satu isi");
tolak("angka rusak", () => parseLabelSize({ ...a4, width: "7O" }), "Lebar label harus");
cek("koma diterima", parseLabelSize({ ...a4, marginTop: "0,5" }).marginTop, 0.5);
const rol = parseLabelSize({ ...PRESETS[0], rows: 9, pageWidth: 1, marginTop: 5, gapY: 3 });
cek("ukuran kertas rol dihitung sendiri", [rol.rows, rol.pageWidth, rol.pageHeight, rol.marginTop], [1, 105, 15, 0]);

// ---- pembagian halaman
const isi = Array.from({ length: 30 }, (_, i) => i + 1);
const hal = labelPages(a4, isi, 5);
cek(
  "30 label mulai dari label ke-6: 19 + 11",
  hal.map((h) => h.length),
  [19, 11],
);
cek("letak label pertama", hal[0][0], { x: 140, y: 37.5, item: 1 });
cek("letak label terakhir", hal[1][10], { x: 70, y: 111.5, item: 30 });
cek(
  "rol 3 kolom",
  labelPages(PRESETS[0], isi.slice(0, 7)).map((h) => h.map((l) => l.x)),
  [[1, 36, 71], [1, 36, 71], [1]],
);

// ---- peringatan
const item = (barcode: string | null, problem: string | null = null): LabelItem => ({
  itemUnitId: 1,
  itemId: 1,
  code: "X",
  name: "X",
  unit: "pcs",
  barcode,
  price: null,
  cost: null,
  problem,
});
cek(
  "barcode panjang di label kecil",
  barcodeIssue(PRESETS[0], item("ABCDEFGHIJKLMNOPQRSTUVWXYZABCDEFGH"))?.fatal,
  true,
);
cek("barcode agak panjang: diperingatkan", barcodeIssue(PRESETS[0], item("ABCDEFGHIJ"))?.fatal, false);
cek("13 angka di label 33 mm: muat dengan peringatan", barcodeIssue(PRESETS[0], item("8991234567890"))?.fatal, false);
cek(
  "barcode biasa",
  [barcodeIssue(PRESETS[0], item("12345678")), barcodeIssue(PRESETS[1], item("8991234567890"))],
  [null, null],
);
cek("satuan tanpa barcode", barcodeIssue(PRESETS[0], item(null, "belum punya barcode")), {
  fatal: true,
  text: "belum punya barcode",
});

console.log(gagal ? `${gagal} GAGAL` : "SEMUA LULUS");
process.exitCode = gagal ? 1 : 0;
