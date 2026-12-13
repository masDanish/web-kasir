// Uji customer display, Modul 5 Tugas 10. Bagian database dijalankan dalam transaksi yang dibatalkan, jadi tidak mengubah data.
//   npx tsx prisma/uji/test-display.ts
import "dotenv/config";
import {
  center,
  DEFAULT_DISPLAY,
  layout,
  pair,
  type DisplayState,
  type DisplayType,
} from "../../src/lib/pos/display-layout";
import {
  deleteDisplayType,
  findDisplayType,
  listDisplayTypes,
  parseDisplayType,
  saveDisplayType,
} from "../../src/lib/pos/display-types";
import { PosError } from "../../src/lib/pos/pos-pricing";
import { DEFAULT_POS_SETTINGS, savePosSettings } from "../../src/lib/pos/pos-settings";
import { prisma } from "../../src/lib/core/prisma";

let gagal = 0;
function cek(nama: string, hasil: unknown, harapan: unknown) {
  const ok = String(hasil) === String(harapan);
  if (!ok) gagal++;
  console.log(`${ok ? "OK   " : "GAGAL"} ${nama}: ${hasil}${ok ? "" : ` (seharusnya ${harapan})`}`);
}
async function tolak(nama: string, fn: () => unknown, potongan: string) {
  try {
    await fn();
    gagal++;
    console.log(`GAGAL ${nama}: seharusnya ditolak`);
  } catch (e) {
    const ok = e instanceof PosError && e.message.includes(potongan);
    if (!ok) gagal++;
    console.log(`${ok ? "OK   " : "GAGAL"} ${nama}: ${e instanceof Error ? e.message : String(e)}`);
  }
}

const tipe = (rows: number, cols: number): DisplayType => ({
  id: "x",
  name: "x",
  rows,
  cols,
  welcome: "Selamat datang",
  thanks: "Terima kasih",
});
const l = (name: string, qty: string, price: string, net: string) => ({ name, qty, unit: "pcs", price, net });
const isi: DisplayState = {
  kind: "cart",
  active: 1,
  total: "123456.5",
  lines: [
    l("Air", "2", "4000", "8000"),
    l("Nama barang yang sangat panjang sekali", "1.5", "5000", "7500"),
    l("Teh", "1", "5000", "5000"),
  ],
};
const garis = (s: string[]) => s.map((x) => `[${x}]`).join("");

cek("kiri dipotong, angka utuh", `[${pair("Nama barang panjang", "1.234.567", 16)}]`, "[Nama b 1.234.567]");
cek("rata tengah", `[${center("abc", 8)}]`, "[  abc   ]");
cek("2 baris: barang aktif dan total", garis(layout(isi, tipe(2, 20))), "[Nama barang ya 7.500][TOTAL      123.456,5]");
cek(
  "4 baris",
  garis(layout(isi, tipe(4, 20))),
  "[1 Teh          5.000][Nama barang yang san][1,5 pcs x 5.0  7.500][TOTAL      123.456,5]".replace(
    "1,5 pcs x 5.0  7.500",
    "1,5 pcs x 5.00 7.500",
  ),
);
cek(
  "2 baris: kembalian",
  garis(layout({ kind: "paid", total: "20000", change: "30000" }, tipe(2, 20))),
  "[TOTAL         20.000][KEMBALI       30.000]",
);
cek(
  "3 baris: ada terima kasih",
  layout({ kind: "paid", total: "1", change: "0" }, tipe(3, 20))[2].trim(),
  "Terima kasih",
);
cek(
  "bayar",
  layout({ kind: "pay", total: "20000" }, tipe(2, 20))
    .map((x) => x.trim())
    .join("/"),
  "TOTAL BELANJA/20.000",
);
cek(
  "sambutan di tengah",
  layout({ kind: "idle" }, tipe(5, 20))
    .map((x) => x.trim())
    .join("/"),
  "//Selamat datang//",
);

// ukuran selalu tepat untuk semua keadaan dan semua ukuran
let salah = 0;
const keadaan: DisplayState[] = [
  { kind: "idle" },
  isi,
  { ...isi, lines: [isi.lines[0]], active: 9 },
  { ...isi, lines: [] },
  { ...isi, lines: Array(30).fill(isi.lines[1]) },
  { kind: "pay", total: "9999999999999.99" },
  { kind: "paid", total: "9999999999999.99", change: "0" },
];
for (let r = 2; r <= 10; r++)
  for (let c = 16; c <= 40; c++)
    for (const k of keadaan) {
      const out = layout(k, { ...tipe(r, c), welcome: "a\nb", thanks: "c\nd\ne" });
      if (out.length !== r || out.some((x) => x.length !== c)) salah++;
    }
cek("ukuran salah dari semua kombinasi", salah, 0);

const form = { name: "Uji", rows: "4", cols: "20", welcome: "Halo\r\nToko", thanks: "Trims" };
cek(
  "isian dibaca",
  JSON.stringify(parseDisplayType(form)),
  '{"name":"Uji","rows":4,"cols":20,"welcome":"Halo\\nToko","thanks":"Trims"}',
);

async function main() {
  await tolak("baris 1", () => parseDisplayType({ ...form, rows: "1" }), "Jumlah baris");
  await tolak("karakter 41", () => parseDisplayType({ ...form, cols: "41" }), "Karakter per baris");
  await tolak("karakter 20.5", () => parseDisplayType({ ...form, cols: "20.5" }), "Karakter per baris");
  await tolak("tanpa nama", () => parseDisplayType({ ...form, name: " " }), "Nama tipe");
  await tolak(
    "sambutan terlalu panjang",
    () => parseDisplayType({ ...form, welcome: "x".repeat(21) }),
    "maksimal 20 karakter",
  );
  await tolak(
    "terima kasih terlalu banyak baris",
    () => parseDisplayType({ ...form, thanks: "1\n2\n3" }),
    "maksimal 2 baris",
  );

  const sebelum = JSON.stringify(await listDisplayTypes(prisma));
  const BATAL = new Error("batal");
  await prisma
    .$transaction(async (tx) => {
      const cab = await tx.branch.create({ data: { code: "UJI10", name: "UJI10" } });
      const a = await saveDisplayType(tx, null, { ...parseDisplayType(form), name: "UJI10 a" });
      await tolak(
        "nama kembar",
        () => saveDisplayType(tx, null, { ...parseDisplayType(form), name: "uji10 A" }),
        "sudah dipakai",
      );
      await saveDisplayType(tx, a.id, { ...parseDisplayType(form), name: "UJI10 a", rows: 6 });
      cek("diubah", (await findDisplayType(tx, a.id)).rows, 6);
      cek("tipe tidak ada memakai bawaan", (await findDisplayType(tx, "hilang")).name, DEFAULT_DISPLAY.name);
      await tolak(
        "cabang memilih tipe yang tidak ada",
        () => savePosSettings(tx, cab.id, { ...DEFAULT_POS_SETTINGS, displayType: "hilang" }),
        "Tipe layar",
      );
      await savePosSettings(tx, cab.id, { ...DEFAULT_POS_SETTINGS, displayType: a.id });
      await tolak("hapus tipe yang dipakai", () => deleteDisplayType(tx, a.id), "sedang dipakai");
      await savePosSettings(tx, cab.id, DEFAULT_POS_SETTINGS);
      await deleteDisplayType(tx, a.id);
      await tolak("hapus dua kali", () => deleteDisplayType(tx, a.id), "tidak ditemukan");
      throw BATAL;
    })
    .catch((e) => {
      if (e !== BATAL) throw e;
    });
  cek("data asli tidak berubah", JSON.stringify(await listDisplayTypes(prisma)) === sebelum, true);
}

main()
  .catch((e) => {
    console.error(e);
    gagal++;
  })
  .finally(async () => {
    await prisma.$disconnect();
    console.log(gagal ? `${gagal} GAGAL` : "SEMUA LULUS");
    if (gagal) process.exitCode = 1;
  });
