// Uji pencarian dengan 20.000 item.
//   npx tsx prisma/uji/test-cari.ts isi     -> buat 20.000 item uji (kode DMY00001...), aman diulang
//   npx tsx prisma/uji/test-cari.ts uji     -> ukur waktu pencarian
//   npx tsx prisma/uji/test-cari.ts hapus   -> hapus semua item uji
import "dotenv/config";
import { countItems, pageItemIds, searchItems } from "../../src/lib/catalog/item-search";
import { prisma } from "../../src/lib/core/prisma";

const N = 20000;
const pad = (i: number) => String(i).padStart(5, "0");
const W1 = ["Beras", "Gula", "Minyak", "Kopi", "Teh", "Susu", "Mie", "Sabun", "Sampo", "Pasta"];
const W2 = ["Premium", "Super", "Ekonomis", "Organik", "Besar", "Sedang", "Mini", "Kecil"];

async function isi() {
  const unit = await prisma.unit.findFirst({ where: { active: true }, orderBy: { id: "asc" } });
  if (!unit) throw new Error("Belum ada satuan. Buat satu satuan dulu di menu Satuan.");
  const sudah = await prisma.item.count({ where: { code: { startsWith: "DMY" } } });
  if (sudah >= N) return console.log(`Sudah ada ${sudah} item uji. Lewati.`);
  const t0 = Date.now();
  for (let start = 1; start <= N; start += 2000) {
    const rows = [];
    for (let i = start; i < start + 2000 && i <= N; i++) {
      rows.push({
        code: `DMY${pad(i)}`,
        name: `${W1[i % W1.length]} ${W2[(i >> 3) % W2.length]} ${i}`,
        type: "GOODS" as const,
        costPrice: "1000",
      });
    }
    await prisma.item.createMany({ data: rows, skipDuplicates: true });
  }
  const items = await prisma.item.findMany({
    where: { code: { startsWith: "DMY" } },
    select: { id: true, code: true },
  });
  for (let s = 0; s < items.length; s += 2000) {
    const part = items.slice(s, s + 2000);
    await prisma.itemUnit.createMany({
      data: part.map((it) => ({ itemId: it.id, unitId: unit.id, conversion: "1", barcode: `8990${it.code.slice(3)}` })),
      skipDuplicates: true,
    });
  }
  console.log(`Selesai: ${items.length} item uji dalam ${((Date.now() - t0) / 1000).toFixed(1)} detik.`);
}

async function ukur(nama: string, fn: () => Promise<unknown>) {
  const waktu: number[] = [];
  for (let i = 0; i < 5; i++) {
    const t = performance.now();
    await fn();
    waktu.push(performance.now() - t);
  }
  waktu.sort((a, b) => a - b);
  const med = waktu[2];
  console.log(`${med < 300 ? "OK   " : "LAMBAT"} ${nama}: ${med.toFixed(0)} ms (terburuk ${waktu[4].toFixed(0)} ms)`);
  return med;
}

async function uji() {
  const total = await prisma.item.count({ where: { code: { startsWith: "DMY" } } });
  console.log(`Item uji di database: ${total}${total < N ? " (belum 20.000, jalankan 'isi' dulu)" : ""}\n`);
  const hasil: number[] = [];
  hasil.push(await ukur("barcode persis 899012000", () => searchItems("899012000")));
  hasil.push(await ukur("kode persis DMY12000", () => searchItems("DMY12000")));
  hasil.push(await ukur("kode huruf kecil dmy12000", () => searchItems("dmy12000")));
  hasil.push(await ukur("awalan kode DMY123", () => searchItems("DMY123")));
  hasil.push(await ukur("awalan nama 'Beras'", () => searchItems("Beras")));
  hasil.push(await ukur("mengandung 'organik'", () => searchItems("organik")));
  hasil.push(await ukur("mengandung angka '1999'", () => searchItems("1999")));
  hasil.push(await ukur("tanpa hasil 'zzzzzz'", () => searchItems("zzzzzz")));
  hasil.push(
    await ukur("daftar item: hitung + halaman 1 (cari 'sedang')", async () => {
      await countItems("sedang");
      await pageItemIds("sedang", 0, 20);
    }),
  );
  hasil.push(
    await ukur("daftar item tanpa pencarian (halaman 1)", async () => {
      await countItems("");
      await pageItemIds("", 0, 20);
    }),
  );

  // kebenaran hasil
  const b = await searchItems("899012000");
  const k = await searchItems("dmy12000");
  console.log("");
  console.log(
    `${b.length === 1 && b[0].code === "DMY12000" && b[0].rank === "barcode" ? "OK   " : "GAGAL"} barcode menghasilkan tepat satu item DMY12000`,
  );
  console.log(
    `${k[0]?.code === "DMY12000" && k[0].rank === "code" ? "OK   " : "GAGAL"} kode persis (huruf kecil) berada di urutan pertama`,
  );
  console.log(
    `${(await searchItems("zzzzzz")).length === 0 ? "OK   " : "GAGAL"} kata tak dikenal tidak menghasilkan apa pun`,
  );
  console.log(
    `${(await searchItems("%")).length === 0 && (await searchItems("DMY_2000")).length === 0 ? "OK   " : "GAGAL"} tanda % dan _ dicari apa adanya, bukan sebagai wildcard`,
  );
  console.log(
    `\nWaktu terburuk dari median: ${Math.max(...hasil).toFixed(0)} ms. ${Math.max(...hasil) < 300 ? "Tidak perlu indeks tambahan." : "Ada yang lambat: kirim hasil ini, kita tambah indeks."}`,
  );
}

async function hapus() {
  const u = await prisma.itemUnit.deleteMany({ where: { item: { code: { startsWith: "DMY" } } } });
  const i = await prisma.item.deleteMany({ where: { code: { startsWith: "DMY" } } });
  console.log(`Dihapus: ${i.count} item dan ${u.count} satuan uji.`);
}

const mode = process.argv[2];
const jalan = mode === "isi" ? isi : mode === "uji" ? uji : mode === "hapus" ? hapus : null;
if (!jalan) {
  console.log("Pakai: npx tsx prisma/uji/test-cari.ts isi | uji | hapus");
  process.exit(1);
}
jalan()
  .then(() => prisma.$disconnect())
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
