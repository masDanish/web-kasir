// Uji ubah harga massal, ekspor Excel, dan impor hasil ekspornya.   npx tsx prisma/uji/test-harga-massal.ts
// Memakai database dari DATABASE_URL; semua data berawalan UJIHM dihapus lagi di akhir.
import "dotenv/config";
import { ItemError } from "../../src/lib/catalog/item-create";
import {
  EXPORT_FIELDS,
  exportRows,
  loadSheet,
  readSheetFilter,
  savePrices,
  sheetParams,
  sheetRows,
  type PriceChange,
} from "../../src/lib/catalog/price-sheet";
import { prisma } from "../../src/lib/core/prisma";
import { autoMap } from "../../src/lib/import/fields";
import { planImport } from "../../src/lib/import/plan";
import { readXlsx } from "../../src/lib/xlsx/read";
import { writeXlsx } from "../../src/lib/xlsx/write";

let gagal = 0;
const cek = (nama: string, ada: unknown, harus: unknown) => {
  const [a, b] = [JSON.stringify(ada), JSON.stringify(harus)];
  if (a === b) return console.log(`OK    ${nama}`);
  gagal++;
  console.log(`GAGAL ${nama}: ${a} (seharusnya ${b})`);
};
const simpan = (c: PriceChange[]) => prisma.$transaction((tx) => savePrices(tx, c));
const tolak = async (nama: string, c: PriceChange[], pesan: string) => {
  try {
    await simpan(c);
    cek(nama, "diterima", pesan);
  } catch (e) {
    cek(nama, e instanceof ItemError && e.message.includes(pesan) ? pesan : (e as Error).message, pesan);
  }
};

async function bersihkan() {
  const milik = { item: { code: { startsWith: "UJIHM" } } };
  await prisma.itemPrice.deleteMany({ where: { itemUnit: milik } });
  await prisma.itemUnit.deleteMany({ where: milik });
  await prisma.item.deleteMany({ where: milik.item });
  await prisma.unit.deleteMany({ where: { name: { startsWith: "UJIHM" } } });
  await prisma.category.deleteMany({ where: { name: { startsWith: "UJIHM" } } });
}

async function main() {
  await bersihkan();
  const pcs = await prisma.unit.create({ data: { name: "UJIHM pcs" } });
  const dus = await prisma.unit.create({ data: { name: "UJIHM dus" } });
  const jenis = await prisma.category.create({ data: { name: "UJIHM jenis" } });
  type Harga = { level?: number; minQty?: string; price: string; markupPercent?: string };
  const item = (
    code: string,
    priceMode: "SINGLE" | "BY_UNIT" | "BY_LEVEL" | "BY_QUANTITY",
    dasar: Harga[],
    besar: Harga[] = [],
    lain: object = {},
  ) =>
    prisma.item.create({
      data: {
        code,
        name: code,
        priceMode,
        ...lain,
        units: {
          create: [
            { unitId: pcs.id, conversion: "1", prices: { create: dasar } },
            { unitId: dus.id, conversion: "12", prices: { create: besar } },
          ],
        },
      },
    });
  await item("UJIHM1", "SINGLE", [{ price: "1000", markupPercent: "25" }], [], { categoryId: jenis.id, rack: "A1" });
  await item("UJIHM2", "BY_UNIT", [{ price: "2000" }]);
  await item(
    "UJIHM3",
    "BY_LEVEL",
    [{ price: "3000" }, { level: 2, price: "2800.5" }, { level: 5, price: "2500" }],
    [{ price: "35000" }],
  );
  await item("UJIHM4", "BY_QUANTITY", [{ price: "4000" }, { minQty: "10", price: "3800" }]);
  await item("UJIHM5", "SINGLE", [{ price: "5000" }], [], { active: false });

  const saring = (o: object = {}) => readSheetFilter({ q: "UJIHM", ...o });
  const muat = async (o: object = {}) => loadSheet(prisma, saring(o), 0, 100);
  const ringkas = async () =>
    (await muat()).map((i) =>
      sheetRows(i).map((r) => `${r.unit.slice(6)} L${r.level} >=${r.minQty.toFixed()} ${r.price?.toFixed() ?? "-"}`),
    );

  console.log("-- baris dan saringan");
  cek("baris menurut cara harga, item nonaktif tidak ikut", await ringkas(), [
    ["pcs L1 >=1 1000"],
    ["pcs L1 >=1 2000", "dus L1 >=1 -"],
    ["pcs L1 >=1 3000", "pcs L2 >=1 2800.5", "pcs L5 >=1 2500", "dus L1 >=1 35000"],
    ["pcs L1 >=1 4000", "pcs L1 >=10 3800", "dus L1 >=1 -"],
  ]);
  const kode = async (o: object) => (await muat(o)).map((i) => i.code);
  cek("jenis", await kode({ jenis: String(jenis.id) }), ["UJIHM1"]);
  cek("rak", await kode({ rak: "a1" }), ["UJIHM1"]);
  cek("tipe harga", await kode({ mode: "BY_LEVEL" }), ["UJIHM3"]);
  cek("saringan ngawur diabaikan", sheetParams(readSheetFilter({ jenis: "x", merek: "-1", mode: "constructor" })), {});

  console.log("-- ekspor lalu impor lagi");
  const berkas = writeXlsx(
    "Harga jual",
    EXPORT_FIELDS.map((f) => ({ header: f.label, number: f.type !== "text" })),
    exportRows(await muat()),
  );
  const sheet = readXlsx(new Uint8Array(berkas), 100);
  const judul = sheet.rows[0].cells.map((c) => c.value);
  const rencana = await planImport(prisma, "item", sheet, autoMap("item", judul), "perbarui");
  cek(
    "hasil ekspor diterima import tanpa kesalahan",
    [rencana.errors, rencana.updated, rencana.created, rencana.units],
    [[], 4, 0, []],
  );
  cek(
    "harga di rencana import sama",
    rencana.items.map((i) => i.units.map((u) => u.prices.map((p) => `${p.level}:${Number(p.price)}`).join())),
    [["1:1000"], ["1:2000", ""], ["1:3000,2:2800.5", "1:35000"], ["1:4000"]],
  );

  console.log("-- simpan");
  const baris = new Map(
    (await muat()).flatMap((i) => sheetRows(i).map((r) => [`${i.code} ${r.unit.slice(6)} ${r.level} ${r.minQty}`, r])),
  );
  const ubah = (nama: string, price: string, old?: string): PriceChange => {
    const r = baris.get(nama)!;
    return { key: r.key, old: old ?? r.price?.toFixed(2) ?? "", price };
  };
  cek(
    "empat harga disimpan",
    await simpan([
      ubah("UJIHM1 pcs 1 1", "1100"),
      ubah("UJIHM2 dus 1 1", "23000"),
      ubah("UJIHM3 pcs 2 1", "2750.25"),
      ubah("UJIHM4 pcs 1 10", "3700"),
    ]),
    4,
  );
  const sesudah = [
    ["pcs L1 >=1 1100"],
    ["pcs L1 >=1 2000", "dus L1 >=1 23000"],
    ["pcs L1 >=1 3000", "pcs L2 >=1 2750.25", "pcs L5 >=1 2500", "dus L1 >=1 35000"],
    ["pcs L1 >=1 4000", "pcs L1 >=10 3700", "dus L1 >=1 -"],
  ];
  cek("hasilnya", await ringkas(), sesudah);
  const p = await prisma.itemPrice.findFirstOrThrow({ where: { itemUnit: { item: { code: "UJIHM1" } } } });
  cek("markup lama dikosongkan", p.markupPercent, null);
  cek("angka sama tidak dihitung", await simpan([ubah("UJIHM2 pcs 1 1", "2000.0")]), 0);

  console.log("-- penolakan");
  const benar = ubah("UJIHM2 pcs 1 1", "9999");
  await tolak("harga sudah diubah orang lain", [benar, ubah("UJIHM1 pcs 1 1", "1200")], "sudah diubah orang lain");
  await tolak("harga dikosongkan", [benar, ubah("UJIHM3 pcs 1 1", "")], "kosong");
  await tolak("harga minus", [benar, ubah("UJIHM3 pcs 1 1", "-1")], "harus angka");
  await tolak("kunci rusak", [benar, { key: "1:1", old: "", price: "1" }], "tidak valid");
  await tolak("satuan tidak ada", [benar, { key: "999999999:1:1", old: "", price: "1" }], "tidak ditemukan");
  const [dasar1, dus1] = await prisma.itemUnit.findMany({
    where: { item: { code: "UJIHM1" } },
    orderBy: { conversion: "asc" },
  });
  await tolak(
    "satu harga: satuan lain ditolak",
    [benar, { key: `${dus1.id}:1:1`, old: "", price: "1" }],
    "sudah berubah",
  );
  await tolak(
    "level baru tidak bisa diselipkan",
    [benar, { key: `${dasar1.id}:2:1`, old: "", price: "1" }],
    "tidak ada",
  );
  cek("yang ditolak tidak menyimpan apa pun", await ringkas(), sesudah);
}

main()
  .catch((e) => {
    gagal++;
    console.error(e);
  })
  .finally(async () => {
    await bersihkan();
    await prisma.$disconnect();
    console.log(gagal ? `\nGAGAL: ${gagal}` : "\nSemua lulus.");
    process.exitCode = gagal ? 1 : 0;
  });
