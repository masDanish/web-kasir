// Uji import Excel (Modul 12): pasangan kolom, nilai, nomor baris salah, semua atau tidak sama sekali.   npx tsx prisma/uji/test-import.ts
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { prisma } from "../../src/lib/core/prisma";
import {
  autoMap,
  checkMapping,
  FIELDS,
  KINDS,
  MAX_ROWS,
  type Field,
  type Kind,
  type Mode,
} from "../../src/lib/import/fields";
import { ImportError, planImport } from "../../src/lib/import/plan";
import { saveImport } from "../../src/lib/import/save";
import { readCell } from "../../src/lib/import/values";
import { readXlsx } from "../../src/lib/xlsx/read";
import { writeXlsx } from "../../src/lib/xlsx/write";

const P = "UJIIM";
let gagal = 0;
const cek = (nama: string, ada: unknown, harus: unknown) => {
  const [a, b] = [JSON.stringify(ada), JSON.stringify(harus)];
  if (a === b) return console.log(`OK    ${nama}`);
  gagal++;
  console.log(`GAGAL ${nama}: ${a} (seharusnya ${b})`);
};
const tolak = async (nama: string, fn: () => Promise<unknown>, pesan: string) => {
  try {
    await fn();
    cek(nama, "diterima", pesan);
  } catch (e) {
    cek(nama, e instanceof ImportError && e.message.includes(pesan) ? pesan : String(e), pesan);
  }
};

async function bersihkan() {
  const name = { startsWith: P };
  const item = { code: name };
  await prisma.importBatch.deleteMany({ where: { fileName: name } });
  await prisma.itemPrice.deleteMany({ where: { itemUnit: { item } } });
  await prisma.itemUnit.deleteMany({ where: { item } });
  await prisma.item.deleteMany({ where: item });
  await prisma.supplier.deleteMany({ where: { code: name } });
  await prisma.customer.deleteMany({ where: { code: name } });
  for (const t of [prisma.unit, prisma.category, prisma.brand, prisma.region, prisma.customerGroup] as const)
    await (t as typeof prisma.unit).deleteMany({ where: { name } });
}

/** Berkas .xlsx sungguhan dari baris teks, jadi pembacanya ikut teruji. "#12" ditulis sebagai angka Excel lewat kolom angka. */
const berkas = (rows: string[][], angka: number[] = []) =>
  readXlsx(
    writeXlsx(
      "Data",
      rows[0].map((header, i) => ({ header, number: angka.includes(i) })),
      rows.slice(1),
    ),
    MAX_ROWS + 1,
  );
const rencana = (kind: Kind, rows: string[][], mode: Mode = "lewati", angka: number[] = []) =>
  planImport(prisma, kind, berkas(rows, angka), autoMap(kind, rows[0]), mode);

async function main() {
  await bersihkan();
  const user = await prisma.user.findFirstOrThrow({ orderBy: { id: "asc" } });
  const simpan = (kind: Kind, rows: string[][], mode: Mode = "lewati", clientKey: string = randomUUID()) =>
    prisma.$transaction(
      (tx) =>
        saveImport(tx, {
          clientKey,
          kind,
          mode,
          source: "EXCEL",
          fileName: `${P}.xlsx`,
          sheet: berkas(rows),
          mapping: autoMap(kind, rows[0]),
          userId: user.id,
        }),
      { timeout: 60_000 },
    );
  const salah = async (kind: Kind, rows: string[][], mode: Mode = "lewati") =>
    (await rencana(kind, rows, mode)).errors.map((e) => `${e.row} ${e.column}: ${e.message}`);

  // 1. pasangan kolom
  cek(
    "judul dikenali, huruf besar dan tanda bintang diabaikan",
    autoMap("item", ["No", "KODE ITEM", "Nama Barang *", "satuan", "Harga Jual (Rp)", "Stok"]),
    { unit: 3, price: 4, code: 1, name: 2 },
  );
  cek("nama persis menang atas nama lain", autoMap("item", ["Harga", "Harga jual", "Kode"]), { code: 2, price: 1 });
  cek("kolom wajib hilang", checkMapping("item", { code: 0 }, 3), "Kolom wajib belum dipasangkan: Nama, Satuan.");
  cek("kolom di luar berkas", !!checkMapping("item", { code: 9, name: 1, unit: 2 }, 3), true);
  for (const kind of Object.keys(KINDS) as Kind[]) {
    const label = FIELDS[kind].map((f) => f.label);
    cek(
      `templat ${kind}: semua judul kembali ke isiannya`,
      Object.entries(autoMap(kind, label)).every(([k, i]) => FIELDS[kind][i].key === k) &&
        Object.keys(autoMap(kind, label)).length === label.length,
      true,
    );
  }

  // 2. nilai sel
  const uang: Field = { key: "x", label: "X", type: "money", samples: [] };
  const baca = (f: Field, value: string, kind: "text" | "number" = "text") => {
    const r = readCell(f, { kind, value });
    return "error" in r ? "tolak" : r.value;
  };
  cek(
    "uang dari teks: yang bisa dibaca dua cara ditolak",
    ["12500", "12500,5", "12500.50", "1.250.000", "1.250.000,75", "Rp 5000", "12.500", "12,500", "-5", "abc"].map((v) =>
      baca(uang, v),
    ),
    ["12500", "12500.5", "12500.5", "1250000", "1250000.75", "5000", "tolak", "tolak", "tolak", "tolak"],
  );
  cek(
    "uang dari angka Excel: dibulatkan setengah ke atas",
    ["3333.335", "12.5", "0"].map((v) => baca(uang, v, "number")),
    ["3333.34", "12.5", "0"],
  );
  const teks: Field = { key: "x", label: "X", type: "text", max: 20, samples: [] };
  cek("barcode lebih dari 15 angka", baca(teks, "1234567890123450000", "number"), "tolak");
  cek("galat Excel", "error" in readCell(teks, { kind: "error", value: "#N/A" }), true);

  // 3. item: satuan bertingkat, harga, master baru
  const H = ["Kode", "Nama", "Satuan", "Isi", "Barcode", "Harga pokok", "Harga jual", "Jenis", "Merek", "Tipe"];
  const HL = [...H, "Harga level 2"];
  const isi = [
    H,
    [`${P}1`, "Teh", `${P}pcs`, "", `${P}B1`, "3200", "5000", `${P}Minum`, `${P}Merek`, ""],
    [`${P}1`, "Teh", `${P}dus`, "24", `${P}B2`, "", "115000", "", "", ""],
    [`${P}2`, "Gula", `${P}KG`, "1", "", "15500.005", "18000", `${P}minum`, "", "Barang"],
    [`${P}3`, "Antar", `${P}pcs`, "", "", "", "10000", "", "", "jasa"],
  ];
  const r1 = await rencana("item", isi);
  cek("tanpa kesalahan", r1.errors, []);
  cek("jumlah baru", [r1.created, r1.updated, r1.skipped], [3, 0, 0]);
  cek("master baru, tanpa kembar beda huruf", [r1.units.length, r1.categories.length, r1.brands.length], [3, 1, 1]);
  cek("pratinjau tidak menyimpan apa pun", await prisma.item.count({ where: { code: { startsWith: P } } }), 0);
  const key = randomUUID();
  cek("tersimpan", await simpan("item", isi, "lewati", key), { created: 3, updated: 0, skipped: 0 });
  const lihat = async (code: string) => {
    const i = await prisma.item.findUniqueOrThrow({
      where: { code },
      include: {
        category: true,
        units: { include: { unit: true, prices: { orderBy: { level: "asc" } } }, orderBy: { conversion: "asc" } },
      },
    });
    return `${i.name}/${i.type}/${i.priceMode}/${i.costPrice}/${i.category?.name ?? "-"} ${i.units
      .map(
        (u) =>
          `${u.unit.name.slice(P.length)}x${u.conversion}@${u.cost}[${u.prices.map((p) => `${p.level}:${p.price}`)}]${u.barcode ?? ""}`,
      )
      .join(" ")}`;
  };
  cek(
    "item dua satuan",
    await lihat(`${P}1`),
    `Teh/GOODS/BY_UNIT/3200/${P}Minum pcsx1@3200[1:5000]${P}B1 dusx24@76800[1:115000]${P}B2`,
  );
  cek("harga pokok dibulatkan", await lihat(`${P}2`), `Gula/GOODS/SINGLE/15500.01/${P}Minum KGx1@15500.01[1:18000]`);
  cek("jasa", (await lihat(`${P}3`)).startsWith("Antar/SERVICE/SINGLE/0/-"), true);
  cek("kunci yang sama tidak menyimpan dua kali", await simpan("item", isi, "lewati", key), {
    created: 3,
    updated: 0,
    skipped: 0,
  });
  cek("riwayat satu kali", await prisma.importBatch.count({ where: { fileName: `${P}.xlsx` } }), 1);
  await tolak("semua sudah ada", () => simpan("item", isi), "semua kode sudah ada");

  // 4. memperbarui: sel kosong tidak menghapus, satuan baru ditambah, kode beda huruf tetap dikenali
  const ubah = [
    H,
    [`${P.toLowerCase()}1`, "Teh Manis", `${P}PCS`, "", "", "3300", "5200", "", "", ""],
    [`${P}1`, "", `${P}pak`, "6", "", "", "30000", "", "", ""],
    [`${P}4`, "Baru", `${P}pcs`, "", "", "", "", "", "", ""],
  ];
  cek("ubah dan tambah", await simpan("item", ubah, "perbarui"), { created: 1, updated: 1, skipped: 0 });
  cek(
    "hasil ubah",
    await lihat(`${P}1`),
    `Teh Manis/GOODS/BY_UNIT/3300/${P}Minum pcsx1@3300[1:5200]${P}B1 pakx6@19800[1:30000] dusx24@76800[1:115000]${P}B2`,
  );
  cek("harga level 2 pada item satu harga ditolak", await salah("item", [HL, [...isi[3], "17000"]], "perbarui"), [
    "2 Harga jual level 2: item ini tidak memakai harga per level. Ganti dulu di halaman Harga item",
  ]);
  const level = [HL, [`${P}5`, "Beras", `${P}pcs`, "", "", "", "78000", "", "", "", "75000"]];
  await simpan("item", level);
  cek("harga per level", await lihat(`${P}5`), "Beras/GOODS/BY_LEVEL/0/- pcsx1@0[1:78000,2:75000]");

  // 5. baris salah: nomor baris seperti di Excel, dan tidak ada yang tersimpan
  const nonaktif = await prisma.unit.create({ data: { name: `${P}mati`, active: false } });
  const rusak = [
    H,
    [`${P}10`, "Benar", `${P}pcs`, "", "", "", "1000", "", "", ""],
    ["", "Tanpa kode", `${P}pcs`, "", "", "", "", "", "", ""],
    [`${P} 11`, "Kode berspasi", `${P}pcs`, "", "", "", "", "", "", ""],
    [`${P}12`, "", `${P}pcs`, "", "", "", "", "", "", ""],
    [`${P}13`, "Harga aneh", `${P}pcs`, "", "", "", "12.500", "", "", ""],
    [`${P}10`, "Benar", `${P}pak`, "1", "", "", "", "", "", ""],
    [`${P}14`, "Barcode dipakai", `${P}pcs`, "", `${P}B1`, "", "", "", "", ""],
    [`${P}15`, "Barcode kode", `${P}pcs`, "", `${P}2`, "", "", "", "", ""],
    [`${P}16`, "Tanpa dasar", `${P}dus`, "12", "", "", "", "", "", ""],
    [`${P}17`, "Rakitan", `${P}pcs`, "", "", "", "", "", "", "Rakitan"],
    [`${P}18`, "Satuan mati", `${P}MATI`, "", "", "", "", "", "", ""],
  ];
  const daftar = await salah("item", rusak);
  cek("kesalahan per baris", daftar, [
    "3 Kode: Kode item wajib diisi.",
    "4 Kode: Kode item 1 sampai 30 karakter: huruf, angka, titik, garis bawah, garis miring, atau minus.",
    "5 Nama: wajib diisi",
    "6 Harga jual: bukan angka yang jelas. Tulis tanpa pemisah ribuan, misalnya 12500",
    "7 Kode: kode sama dengan baris 2",
    `8 Barcode: sudah dipakai item ${P}1`,
    "9 Barcode: sama dengan kode item lain",
    "10 Isi satuan: satuan dasar (isi 1) untuk kode ini tidak ada",
    "11 Tipe: pilihannya Barang, Jasa, atau Non Inventory",
    "12 Satuan: sudah nonaktif. Aktifkan dulu atau pakai yang lain",
  ]);
  const jumlah = () =>
    Promise.all([
      prisma.item.count(),
      prisma.itemUnit.count(),
      prisma.unit.count(),
      prisma.category.count(),
      prisma.importBatch.count(),
    ]);
  const sebelum = await jumlah();
  await tolak("berkas bersalah ditolak", () => simpan("item", rusak), "10 kesalahan, tidak ada yang disimpan");
  cek("tidak ada sisa setengah", await jumlah(), sebelum);
  // kegagalan database di tengah penyimpanan juga tidak menyisakan apa pun
  const baru = [H, [`${P}20`, "Satu", `${P}baru`, "", "", "", "1", `${P}JenisBaru`, "", ""]];
  let pesan = "";
  await prisma
    .$transaction(async (tx) => {
      await saveImport(tx, {
        clientKey: randomUUID(),
        kind: "item",
        mode: "lewati",
        source: "EXCEL",
        fileName: `${P}.xlsx`,
        sheet: berkas(baru),
        mapping: autoMap("item", H),
        userId: user.id,
      });
      throw new Error("listrik padam");
    })
    .catch((e: Error) => (pesan = e.message));
  cek("gagal di ujung", [pesan, await jumlah()], ["listrik padam", sebelum]);

  // 6. dua penyimpanan bersamaan untuk kode yang sama
  const dua = await Promise.allSettled([simpan("item", baru), simpan("item", baru)]);
  cek("bersamaan: satu berhasil, satu ditolak", dua.map((d) => d.status).sort(), ["fulfilled", "rejected"]);
  cek("bersamaan: satu item", await prisma.item.count({ where: { code: `${P}20` } }), 1);

  // 7. supplier dan pelanggan
  const SH = ["Kode", "Nama", "Telepon", "Termin", "Email", "Keterangan"];
  await simpan("supplier", [SH, [`${P}S1`, "CV Uji", "0812", "30", "a@b.co", ""]]);
  await simpan("supplier", [SH, [`${P}S1`, "CV Uji Baru", "", "", "", "x"]], "perbarui");
  const s = await prisma.supplier.findUniqueOrThrow({ where: { code: `${P}S1` } });
  cek(
    "supplier diperbarui, sel kosong dibiarkan",
    [s.name, s.phone, s.creditDays, s.note],
    ["CV Uji Baru", "0812", 30, "x"],
  );
  cek("supplier salah", await salah("supplier", [SH, [`${P}S2`, "A", "", "1,5", "bukan", ""]]), [
    "2 Termin kredit: harus hari bulat, 0 sampai 3650",
    "2 Email: format email tidak valid",
  ]);
  await prisma.customerGroup.create({ data: { name: `${P}Grosir` } });
  await prisma.region.createMany({ data: [{ name: `${P}Utara` }, { name: `${P}Utara` }] });
  const CH = ["Kode", "Nama", "Limit kredit", "Grup", "Wilayah", "NIK"];
  cek(
    "pelanggan salah",
    await salah("pelanggan", [
      CH,
      [`${P}C1`, "A", "", `${P}Tidak ada`, "", "123"],
      [`${P}C2`, "B", "", "", `${P}Utara`, ""],
    ]),
    [
      "2 NIK: harus 16 digit angka",
      "2 Grup: Grup pelanggan belum ada. Tambahkan dulu atau kosongkan",
      "3 Wilayah: ada 2 wilayah bernama sama",
    ],
  );
  await simpan("pelanggan", [CH, [`${P}C1`, "Bu Uji", "1.500.000", `${P}grosir`, "", "3201010101010001"]]);
  const c = await prisma.customer.findUniqueOrThrow({ where: { code: `${P}C1` }, include: { group: true } });
  cek("pelanggan", [c.creditLimit.toFixed(), c.group?.name, c.nik], ["1500000", `${P}Grosir`, "3201010101010001"]);
  const telp = await rencana("supplier", [SH, [`${P}S3`, "A", "81234567", "", "", ""]], "lewati", [2]);
  cek("telepon yang kehilangan nol diberi tahu", telp.notes.length, 1);

  // 8. kecepatan dengan jumlah baris terbanyak
  const besar = [
    H,
    ...Array.from({ length: MAX_ROWS / 2 }, (_, i) => [
      [`${P}Z${i}`, `Barang ${i}`, `${P}pcs`, "", `${P}Z-${i}`, "1000", "1500", `${P}J${i % 20}`, "", ""],
      [`${P}Z${i}`, `Barang ${i}`, `${P}dus`, "12", "", "", "17000", "", "", ""],
    ]).flat(),
  ];
  let mulai = Date.now();
  await simpan("item", besar);
  console.log(`${MAX_ROWS} baris baru: ${Date.now() - mulai} ms`);
  mulai = Date.now();
  cek("memperbarui semuanya", (await simpan("item", besar, "perbarui")).updated, MAX_ROWS / 2);
  console.log(`${MAX_ROWS} baris diperbarui: ${Date.now() - mulai} ms`);

  await prisma.unit.delete({ where: { id: nonaktif.id } });
}

main()
  .catch((e) => {
    gagal++;
    console.error(e);
  })
  .finally(async () => {
    await bersihkan().catch((e) => console.error(e));
    await prisma.$disconnect();
    console.log(gagal ? `${gagal} GAGAL` : "SEMUA LULUS");
    process.exitCode = gagal ? 1 : 0;
  });
