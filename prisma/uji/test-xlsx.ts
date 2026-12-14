// Uji pembaca dan penulis .xlsx (Modul 12), murni tanpa database.   npx tsx prisma/uji/test-xlsx.ts
// berkas/excel.xlsx dibuat Microsoft Excel sungguhan, jadi pembacanya tidak hanya diuji dengan buatan sendiri.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { plainNumber, readXlsx, XlsxError } from "../../src/lib/xlsx/read";
import { writeXlsx } from "../../src/lib/xlsx/write";
import { makeZip, Zip } from "../../src/lib/xlsx/zip";

let gagal = 0;
const cek = (nama: string, ada: unknown, harus: unknown) => {
  const [a, b] = [JSON.stringify(ada), JSON.stringify(harus)];
  if (a === b) return console.log(`OK    ${nama}`);
  gagal++;
  console.log(`GAGAL ${nama}: ${a} (seharusnya ${b})`);
};
const tolak = (nama: string, data: Uint8Array, pesan: string) => {
  try {
    readXlsx(data, 100);
    cek(nama, "diterima", pesan);
  } catch (e) {
    cek(nama, e instanceof XlsxError && e.message.includes(pesan) ? pesan : String(e), pesan);
  }
};

// 1. berkas dari Excel: lembar tersembunyi dilewati, nomor baris asli, teks berformat, rumus, galat
const asli = readFileSync(join(__dirname, "berkas", "excel.xlsx"));
const s = readXlsx(asli, 100);
cek("lembar terlihat", s.name, "Data & isi");
cek(
  "nomor baris seperti di Excel",
  s.rows.map((r) => r.no),
  [1, 2, 3, 6, 7],
);
const isi = s.rows.map((r) => r.cells.map((c) => `${c.kind[0]}:${c.value}`).join("|"));
cek("judul dan kolom kosong di tengah", isi[0], "t:Kode|t:Nama|t:Angka|t:|t:Kolom E");
cek("nol di depan, tanda baca, pecahan, barcode", isi[1], 't:00123|t:Teh "Manis" <1> & lagi|n:3.3|t:|n:8991234567890');
cek("teks setengah tebal dan ya/tidak", isi[2], "t:X-1|t:tebal biasa|n:1250000.5|t:|t:ya");
cek("ganti baris, angka kecil, galat rumus", isi[3], "t:X-2|t:dua\nbaris|n:0.000012|t:|e:#DIV/0!");
cek("hasil rumus teks, angka besar, tanggal", isi[4].slice(0, 41), "t:X-3|t:rumus X-2|n:1500000000000000000|t");

// 2. angka
cek(
  "angka tanpa bentuk eksponen",
  ["1.1000000000000001", "1E+3", "-2.5E-3", "0", "-0", "123456789012345", "99999999999.99", "", "abc"].map(plainNumber),
  ["1.1", "1000", "-0.0025", "0", "0", "123456789012345", "99999999999.99", null, null],
);

// 3. tulis lalu baca lagi
const tulis = writeXlsx(
  "Templat <1>",
  [{ header: "Kode" }, { header: "Harga", number: true }, { header: "Ket" }],
  [
    ["0001", "1250.5", "a & b <c> \"d\" 'e'"],
    ["=1+1", null, " spasi "],
  ],
);
const balik = readXlsx(tulis, 100);
cek("nama lembar", balik.name, "Templat <1>");
cek(
  "tulis lalu baca",
  balik.rows.map((r) => r.cells.map((c) => c.value)),
  [
    ["Kode", "Harga", "Ket"],
    ["0001", "1250.5", "a & b <c> \"d\" 'e'"],
    ["=1+1", "", " spasi "],
  ],
);

// 4. awalan nama XML, sel tanpa alamat, dan lembar tanpa isi
const paket = (sheet: string) =>
  makeZip([
    ["xl/workbook.xml", '<x:workbook><x:sheets><x:sheet name="A" r:id="r1"/></x:sheets></x:workbook>'],
    ["xl/_rels/workbook.xml.rels", "<Relationships><Relationship Target='/xl/s.xml' Id='r1'/></Relationships>"],
    ["xl/s.xml", sheet],
  ]);
const x = readXlsx(
  paket("<x:sheetData><x:row><x:c><x:v>1</x:v></x:c><x:c/><x:c t='str'><x:v>b</x:v></x:c></x:row></x:sheetData>"),
  9,
);
cek("awalan nama dan sel tanpa alamat", [x.rows[0].no, ...x.rows[0].cells.map((c) => c.value)], [1, "1", "", "b"]);
cek("lembar kosong", readXlsx(paket("<worksheet><sheetData/></worksheet>"), 9).rows, []);

// 5. berkas yang harus ditolak
tolak("bukan zip", Buffer.from("kode;nama\n1;2\n".repeat(20)), "bukan .xlsx");
tolak("kosong", Buffer.alloc(0), "bukan .xlsx");
tolak("format .xls lama", Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0]), Buffer.alloc(600)]), ".xls lama");
tolak("zip lain", makeZip([["a.txt", "halo"]]), "Excel Workbook");
for (const n of [100, 2000, asli.length - 30]) tolak(`terpotong di ${n}`, asli.subarray(0, n), "bukan .xlsx");
let aneh = 0;
for (let i = 0; i < 300; i++) {
  const rusak = Buffer.from(asli);
  for (let k = 0; k < 8; k++) rusak[(i * 7919 + k * 1237) % rusak.length] ^= 1 + ((i + k) % 255);
  try {
    readXlsx(rusak, 100);
  } catch (e) {
    if (!(e instanceof XlsxError)) {
      aneh++;
      console.log(String(e).slice(0, 120));
    }
  }
}
cek("300 berkas yang dirusak: galat tak terduga", aneh, 0);
const banyak = writeXlsx(
  "A",
  [{ header: "x" }],
  Array.from({ length: 101 }, () => ["1"]),
);
tolak("terlalu banyak baris", banyak, "Maksimal 100 baris");
const bom = makeZip([
  ["xl/workbook.xml", " ".repeat(101 * 1024 * 1024)],
  ["xl/_rels/workbook.xml.rels", "x"],
]);
tolak(`berkas ${Math.round(bom.length / 1024)} KB yang mengembang 101 MB`, bom, "terlalu besar");
cek("bagian yang tidak ada", new Zip(makeZip([["a", "b"]])).text("c"), null);

// 6. kecepatan
const mulai = Date.now();
const kolom = Array.from({ length: 20 }, (_, i) => ({ header: `K${i}` }));
const baris = Array.from({ length: 10_000 }, (_, i) => kolom.map((_, k) => `isi ${i} ${k}`));
const n = readXlsx(writeXlsx("A", kolom, baris), 20_000).rows.length;
console.log(`10.000 baris x 20 kolom: tulis dan baca ${Date.now() - mulai} ms`);
cek("baris besar", n, 10_001);

console.log(gagal ? `${gagal} GAGAL` : "SEMUA LULUS");
process.exitCode = gagal ? 1 : 0;
