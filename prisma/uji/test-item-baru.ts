// Uji item baru, duplikasi item, dan daftar item bersaring.   npx tsx prisma/uji/test-item-baru.ts
// Memakai database dari DATABASE_URL; semua data berawalan UJIIB dihapus lagi di akhir.
import "dotenv/config";
import { createItem, ItemError, type NewItem } from "../../src/lib/catalog/item-create";
import { countItems, pageItemIds } from "../../src/lib/catalog/item-search";
import { prisma } from "../../src/lib/core/prisma";

let gagal = 0;
const cek = (nama: string, ada: unknown, harus: unknown) => {
  const [a, b] = [JSON.stringify(ada), JSON.stringify(harus)];
  if (a === b) return console.log(`OK    ${nama}`);
  gagal++;
  console.log(`GAGAL ${nama}: ${a} (seharusnya ${b})`);
};
const buat = (input: NewItem) => prisma.$transaction((tx) => createItem(tx, input));
const tolak = async (nama: string, input: NewItem, pesan: string) => {
  try {
    await buat(input);
    cek(nama, "diterima", pesan);
  } catch (e) {
    cek(nama, e instanceof ItemError && e.message.includes(pesan) ? pesan : (e as Error).message, pesan);
  }
};

async function bersihkan() {
  const milik = { item: { code: { startsWith: "UJIIB" } } };
  await prisma.assemblyPart.deleteMany({ where: { assembly: milik.item } });
  await prisma.groupDiscount.deleteMany({ where: milik });
  await prisma.itemPrice.deleteMany({ where: { itemUnit: milik } });
  await prisma.itemUnit.deleteMany({ where: milik });
  await prisma.item.deleteMany({ where: milik.item });
  await prisma.unit.deleteMany({ where: { name: { startsWith: "UJIIB" } } });
  await prisma.category.deleteMany({ where: { name: { startsWith: "UJIIB" } } });
  await prisma.customerGroup.deleteMany({ where: { name: { startsWith: "UJIIB" } } });
}
const lihat = (id: number) =>
  prisma.item.findUniqueOrThrow({
    where: { id },
    include: {
      units: { include: { unit: true, prices: { orderBy: { level: "asc" } } }, orderBy: { conversion: "asc" } },
      groupDiscounts: true,
      components: true,
      image: true,
    },
  });

async function main() {
  await bersihkan();
  const pcs = await prisma.unit.create({ data: { name: "UJIIB pcs" } });
  const dus = await prisma.unit.create({ data: { name: "UJIIB dus" } });
  const mati = await prisma.unit.create({ data: { name: "UJIIB mati", active: false } });
  const [jenisA, jenisB] = [
    await prisma.category.create({ data: { name: "UJIIB A" } }),
    await prisma.category.create({ data: { name: "UJIIB B" } }),
  ];
  const grup = await prisma.customerGroup.create({ data: { name: "UJIIB grup" } });
  const isi = (code: string, over: Partial<NewItem> = {}, data: Partial<NewItem["data"]> = {}): NewItem => ({
    data: { code, name: `UJIIB ${code}`, costPrice: "1000", ...data },
    image: null,
    barcode: "",
    unitId: pcs.id,
    commission: "",
    price: "",
    markup: "",
    copyFrom: null,
    ...over,
  });

  console.log("-- item baru");
  const a = await buat(
    isi(
      "UJIIB1",
      { barcode: "UJIIBBAR1", markup: "25", commission: "50" },
      { categoryId: jenisB.id, taxKind: "A", taxCode: "000000" },
    ),
  );
  let x = await lihat(a.id);
  const u = x.units[0];
  cek(
    "satuan dasar",
    [x.units.length, u.barcode, Number(u.conversion), Number(u.cost), Number(u.salesCommission)],
    [1, "UJIIBBAR1", 1, 1000, 50],
  );
  cek("harga dari markup", [Number(u.prices[0].price), Number(u.prices[0].markupPercent)], [1250, 25]);
  cek("data pajak", [x.taxKind, x.taxCode], ["A", "000000"]);
  const tanpa = await lihat((await buat(isi("UJIIB2", {}, { categoryId: jenisA.id, type: "SERVICE" }))).id);
  cek("harga boleh kosong", tanpa.units[0].prices.length, 0);

  console.log("-- penolakan");
  await tolak("kode sama, beda huruf", isi("ujiib1"), "sudah dipakai");
  await tolak("barcode dipakai", isi("UJIIB3", { barcode: "UJIIBBAR1" }), "sudah dipakai item UJIIB1");
  await tolak("barcode sama dengan kode item", isi("UJIIB3", { barcode: "UJIIB2" }), "sama dengan kode item");
  await tolak("satuan kosong", isi("UJIIB3", { unitId: null }), "wajib dipilih");
  await tolak("satuan nonaktif", isi("UJIIB3", { unitId: mati.id }), "nonaktif");
  await tolak("harga minus", isi("UJIIB3", { price: "-1" }), "Harga harus angka");
  await tolak("komisi salah", isi("UJIIB3", { commission: "abc" }), "Komisi sales");
  await tolak("markup tanpa harga pokok", isi("UJIIB3", { markup: "10" }, { costPrice: "0" }), "masih 0");
  await tolak("asal duplikasi tidak ada", isi("UJIIB3", { copyFrom: 2_000_000_000 }), "tidak ditemukan");
  cek("yang ditolak tidak tersimpan", await prisma.item.count({ where: { code: "UJIIB3" } }), 0);

  console.log("-- duplikasi");
  await prisma.item.update({ where: { id: a.id }, data: { priceMode: "BY_LEVEL", discount: "5+2" } });
  await prisma.itemPrice.create({ data: { itemUnitId: u.id, level: 2, price: "1100" } });
  await prisma.itemUnit.create({
    data: {
      itemId: a.id,
      unitId: dus.id,
      conversion: "12",
      cost: "11500",
      barcode: "UJIIBDUS",
      prices: { create: { price: "14000" } },
    },
  });
  await prisma.groupDiscount.create({ data: { itemId: a.id, groupId: grup.id, discount: "3" } });
  await prisma.itemImage.create({ data: { itemId: a.id, mime: "image/png", data: new Uint8Array([1, 2, 3]) } });
  x = await lihat((await buat(isi("UJIIB4", { copyFrom: a.id, barcode: "UJIIBBAR4" }))).id);
  cek("mode harga dan diskon ikut", [x.priceMode, x.discount], ["BY_LEVEL", "5+2"]);
  cek(
    "satuan ikut, barcode satuan lain tidak",
    x.units.map((r) => [r.unit.name, Number(r.conversion), Number(r.cost), r.barcode]),
    [
      ["UJIIB pcs", 1, 1000, "UJIIBBAR4"],
      ["UJIIB dus", 12, 11500, null],
    ],
  );
  cek("komisi ikut", Number(x.units[0].salesCommission), 50);
  cek(
    "harga semua satuan ikut",
    x.units.map((r) => r.prices.map((p) => Number(p.price))),
    [[1250, 1100], [14000]],
  );
  cek("diskon grup dan gambar ikut", [x.groupDiscounts[0]?.discount, x.image?.data.length], ["3", 3]);
  x = await lihat((await buat(isi("UJIIB5", { copyFrom: a.id }, { costPrice: "2000" }))).id);
  cek(
    "harga pokok diubah: tiap satuan dihitung ulang",
    x.units.map((r) => Number(r.cost)),
    [2000, 24000],
  );
  const rakitan = await buat(isi("UJIIB6", {}, { type: "ASSEMBLY" }));
  await prisma.assemblyPart.create({ data: { assemblyId: rakitan.id, componentId: a.id, qty: "2" } });
  x = await lihat((await buat(isi("UJIIB7", { copyFrom: rakitan.id }, { type: "ASSEMBLY" }))).id);
  cek(
    "komponen rakitan ikut",
    x.components.map((c) => [c.componentId === a.id, Number(c.qty)]),
    [[true, 2]],
  );
  x = await lihat((await buat(isi("UJIIB8", { copyFrom: rakitan.id }, { type: "GOODS" }))).id);
  cek("komponen tidak ikut bila tipenya diganti", x.components.length, 0);

  console.log("-- daftar item");
  const kode = async (o: Parameters<typeof pageItemIds>[3], skip = 0, take = 50) => {
    const ids = await pageItemIds("UJIIB", skip, take, o);
    const rows = await prisma.item.findMany({ where: { id: { in: ids } }, select: { id: true, code: true } });
    return ids.map((id) => rows.find((r) => r.id === id)!.code.slice(5)).join("");
  };
  cek("semua", [await countItems("UJIIB"), await kode({})], [7, "1245678"]);
  cek("urut kode turun", await kode({ sort: "kode", desc: true }), "8765421");
  cek("tipe jasa", [await countItems("UJIIB", "SERVICE"), await kode({ type: "SERVICE" })], [1, "2"]);
  cek("urut jenis, tanpa jenis di akhir", await kode({ sort: "jenis" }), "2145678");
  cek("urut jenis turun, tanpa jenis tetap di akhir", await kode({ sort: "jenis", desc: true }), "1245678");
  cek("urut merek", (await kode({ sort: "merek" })).length, 7);
  cek("halaman kedua", await kode({ sort: "kode" }, 2, 2), "45");
  cek(
    "tanpa kata, dengan tipe",
    (await pageItemIds("", 0, 5, { type: "SERVICE" })).length > 0 && (await countItems("", "SERVICE")) > 0,
    true,
  );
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
