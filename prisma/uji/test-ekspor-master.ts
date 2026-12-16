// Uji ekspor master ke Excel (hasilnya bisa diimpor lagi tanpa mengubah apa pun) dan kode otomatis master.
// Semuanya di dalam transaksi yang dibatalkan.   npx tsx prisma/uji/test-ekspor-master.ts
import "dotenv/config";
import type { Prisma } from "../../src/generated/prisma/client";
import { checkAutoFormat, nextAutoCode, readAutoFormats, saveAutoFormat } from "../../src/lib/core/auto-code";
import { checkCode } from "../../src/lib/core/party";
import { prisma } from "../../src/lib/core/prisma";
import { exportFields, exportMaster } from "../../src/lib/import/export";
import { autoMap, MAX_ROWS, type Kind } from "../../src/lib/import/fields";
import { planImport } from "../../src/lib/import/plan";
import { readXlsx } from "../../src/lib/xlsx/read";
import { writeXlsx } from "../../src/lib/xlsx/write";
import { cek, hitung } from "./uji-stok-data";

const P = "UJIEKS";
type Tx = Prisma.TransactionClient;
class Batal extends Error {}
const coba = (fn: (tx: Tx) => Promise<void>) =>
  prisma
    .$transaction(
      async (tx) => {
        await fn(tx);
        throw new Batal();
      },
      { timeout: 60_000 },
    )
    .catch((e) => {
      if (!(e instanceof Batal)) throw e;
    });

async function kodeOtomatis(tx: Tx) {
  console.log("-- kode otomatis");
  await tx.setting.deleteMany({ where: { key: "kode-master" } });
  cek("bawaan", (await readAutoFormats(tx)).supplier.pattern, "SP[CNT]");
  const simpan = (pattern: string, digits = 4, lastNo = 0) =>
    saveAutoFormat(tx, "supplier", { pattern, digits, lastNo });
  cek("tanpa [CNT]", !!(await simpan("SP")), true);
  cek("dua [CNT]", !!(await simpan("[CNT][CNT]")), true);
  cek("huruf terlarang", !!(await simpan("S P[CNT]")), true);
  cek("sama dengan pelanggan", await simpan("pl[CNT]"), "Pola sama dengan Pelanggan.");
  cek("digit 0", !!checkAutoFormat({ pattern: "A[CNT]", digits: 0, lastNo: 0 }), true);
  cek("pola sah", await simpan(`${P}-[CNT]`, 3, 7), null);
  await tx.supplier.create({ data: { code: `${P.toLowerCase()}-009`, name: "Diketik sendiri" } });
  const kode: string[] = [];
  for (let i = 0; i < 3; i++) {
    const code = await nextAutoCode(tx, "supplier");
    await tx.supplier.create({ data: { code, name: `Otomatis ${i}` } });
    kode.push(code);
  }
  cek("berurutan dan melewati kode terpakai", kode.join(" "), `${P}-008 ${P}-010 ${P}-011`);
  await simpan(`${P}-[CNT]`, 3, 0);
  await tx.supplier.createMany({
    data: Array.from({ length: 130 }, (_, i) => ({
      code: `${P}-${String(i + 1).padStart(3, "0")}`,
      name: "Isi",
    })).filter((s) => !kode.includes(s.code) && s.code !== `${P}-009`),
  });
  cek("lebih dari seratus kode terpakai", await nextAutoCode(tx, "supplier"), `${P}-131`);
  cek("pola terpanjang tetap kode yang sah", checkCode("ABCDEFGHIJK" + "9".repeat(9)), null);
}

async function ekspor(tx: Tx) {
  console.log("-- ekspor");
  const nama = (n: string) => ({ data: { name: `${P} ${n}` } });
  const [pcs, dus] = [await tx.unit.create(nama("pcs")), await tx.unit.create(nama("dus"))];
  const [jenis, merek] = [await tx.category.create(nama("Minum")), await tx.brand.create(nama("Merek"))];
  const [grup, wilayah] = [await tx.customerGroup.create(nama("Grup")), await tx.region.create(nama("Utara"))];
  const sales = await tx.salesperson.create({ data: { code: `${P}-SL`, name: "Sales" } });
  const supplier = await tx.supplier.create({
    data: { code: `${P}-SP`, name: "=1+1", phone: "0800", creditDays: 14, taxNumber: "0012345678901234" },
  });
  await tx.customer.create({
    data: {
      code: `${P}-PL`,
      name: "Pelanggan uji",
      creditLimit: "1500000.5",
      groupId: grup.id,
      regionId: wilayah.id,
      salespersonId: sales.id,
      nik: "0000000000000001",
    },
  });
  await tx.item.create({
    data: {
      code: `${P}-1`,
      name: "Teh",
      costPrice: "3200",
      minStock: "12.5",
      rack: "A1",
      discount: "10+5",
      priceMode: "BY_UNIT",
      categoryId: jenis.id,
      brandId: merek.id,
      supplierId: supplier.id,
      units: {
        create: [
          { unitId: dus.id, conversion: "24", prices: { create: { price: "115000" } } },
          { unitId: pcs.id, conversion: "1", barcode: "0012345678905", prices: { create: { price: "5000.5" } } },
        ],
      },
    },
  });
  await tx.item.create({
    data: {
      code: `${P}-2`,
      name: "Paket",
      type: "ASSEMBLY",
      units: { create: { unitId: pcs.id, conversion: "1", prices: { create: { price: "9000" } } } },
    },
  });

  const baris = (kind: Kind, q: string) => exportMaster(tx, kind, { q, take: MAX_ROWS + 1 });
  const isi = async (kind: Kind, q = P) => {
    const label = exportFields(kind).map((f) => f.label);
    const rows = await baris(kind, q);
    return rows.map((r) => Object.fromEntries(r.flatMap((v, i) => (v === null ? [] : [[label[i], v]]))));
  };
  cek(
    "harga pokok tidak ikut",
    exportFields("item").some((f) => f.key === "costPrice"),
    false,
  );
  // pageItemIds membaca lewat koneksi lain, jadi item di transaksi ini diperiksa lewat rencana di bawah
  const s = (await isi("supplier", `${P}-SP`))[0];
  cek("supplier", `${s.Nama}|${s["Termin kredit"]}|${s.NPWP}`, "=1+1|14|0012345678901234");
  const p = (await isi("pelanggan"))[0];
  cek(
    "pelanggan",
    `${p["Batas kredit"]}|${p.Grup}|${p.Wilayah}|${p.Sales}|${p.NIK}`,
    `1500000.5|${P} Grup|${P} Utara|${P}-SL|0000000000000001`,
  );
  const bolak = async (kind: Kind, rows: (string | null)[][]) => {
    const f = exportFields(kind);
    const berkas = writeXlsx(
      "Uji",
      f.map((x) => ({ header: x.label, number: x.type !== "text" })),
      rows,
    );
    const sheet = readXlsx(new Uint8Array(berkas), MAX_ROWS + 1);
    return planImport(
      tx,
      kind,
      sheet,
      autoMap(
        kind,
        f.map((x) => x.label),
      ),
      "perbarui",
    );
  };
  for (const kind of ["supplier", "pelanggan"] as const) {
    const r = await bolak(kind, await baris(kind, P));
    cek(`${kind} bisa diimpor lagi`, `${r.errors.length} ${r.created} ${r.updated}`, "0 0 1");
  }
}

/** Item yang sudah ada di database: semuanya harus bisa dibaca lagi oleh Import Excel tanpa data baru. */
async function itemNyata() {
  console.log("-- item di database");
  const f = exportFields("item");
  const rows = (await exportMaster(prisma, "item", { take: 2000 })).slice(0, 2000);
  const kode = new Set(rows.map((r) => r[0]));
  const harus = await prisma.itemUnit.count({ where: { item: { code: { in: [...kode] as string[] } } } });
  cek("satu baris tiap satuan", rows.length === harus || rows.length === 2000, true);
  const berkas = writeXlsx(
    "Uji",
    f.map((x) => ({ header: x.label, number: x.type !== "text" })),
    rows,
  );
  const plan = await planImport(
    prisma,
    "item",
    readXlsx(new Uint8Array(berkas), MAX_ROWS + 1),
    autoMap(
      "item",
      f.map((x) => x.label),
    ),
    "perbarui",
  );
  const salah = plan.errors.filter((e) => !/nonaktif|satuan dasar \(isi 1\)/.test(e.message)); // master nonaktif memang ditolak
  if (salah.length) console.log(salah.slice(0, 5));
  cek("semua baris bisa dibaca lagi", salah.length, 0);
  cek(
    "tidak ada item, satuan, jenis, atau merek baru",
    [plan.created, plan.units.length, plan.categories.length, plan.brands.length].join(),
    "0,0,0,0",
  );
}

coba(kodeOtomatis)
  .then(() => coba(ekspor))
  .then(itemNyata)
  .catch((e) => {
    hitung.gagal++;
    console.error(e);
  })
  .finally(async () => {
    await prisma.$disconnect();
    console.log(hitung.gagal ? `${hitung.gagal} GAGAL` : "SEMUA LULUS");
    process.exitCode = hitung.gagal ? 1 : 0;
  });
