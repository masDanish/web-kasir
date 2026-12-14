// Data contoh untuk mencoba kasir, pembelian, penjualan, persediaan, keuangan, dan laporan. Aman diulang: yang sudah ada tidak diubah
// (kecuali supplier utama item contoh yang masih kosong) dan stok tidak ditambah lagi.
//   npx tsx prisma/data-contoh.ts
// Semua kode berawalan "CTH" (akun memakai kode angka). Hanya untuk database lokal.
import "dotenv/config";
import sharp from "sharp"; // ikut terpasang bersama Next.js
import { advisoryLock } from "../src/lib/core/lock";
import { mappedAccounts, postJournal } from "../src/lib/accounting/journal";
import { nextNumber } from "../src/lib/core/numbering";
import { prisma } from "../src/lib/core/prisma";
import { postStockIn } from "../src/lib/stock/stock";
import { itemAccounts } from "../src/lib/stock/stock-journal";

const AKUN = [
  ["1100", "Kas Toko", "ASSET", ["PO_KAS", "BELI_TUNAI", "RB_TUNAI", "SO_KAS", "JUAL_TUNAI", "RJ_TUNAI"]],
  ["1101", "Kas Kasir", "ASSET", ["KSR_TUNAI"]],
  ["1102", "Bank Contoh", "ASSET", ["KSR_DEBIT", "JUAL_DEBIT"]],
  ["1103", "Piutang Kartu Kredit", "ASSET", ["KSR_KK", "JUAL_KK"]],
  ["1104", "Saldo E-Money", "ASSET", []],
  ["1105", "Uang Muka Pembelian", "ASSET", ["PO_DP"]],
  ["1106", "Pajak Masukan", "ASSET", ["BELI_PAJAK", "RB_PAJAK"]],
  ["1107", "Piutang Usaha", "ASSET", ["JUAL_KREDIT", "RJ_KREDIT"]], // retur memakai akun piutang yang sama
  ["1301", "Persediaan Barang", "ASSET", ["ITEM_PERS"]],
  ["2101", "Pajak Keluaran", "LIABILITY", ["KSR_PAJAK", "JUAL_PAJAK", "RJ_PAJAK"]],
  ["2102", "Hutang Usaha", "LIABILITY", ["BELI_KREDIT", "RB_KREDIT"]], // retur memakai akun hutang yang sama
  ["2103", "Uang Muka Penjualan", "LIABILITY", ["SO_DP"]],
  ["3101", "Modal Awal Persediaan", "EQUITY", ["SA_HPP"]],
  ["4101", "Penjualan", "REVENUE", ["ITEM_JUAL", "ITEM_NONINVENTORY"]],
  ["4102", "Pendapatan Jasa", "REVENUE", ["ITEM_JASA"]],
  ["4103", "Potongan Penjualan", "REVENUE", ["KSR_POT", "JUAL_POT", "RJ_POT"]],
  ["4104", "Pendapatan Biaya Lain", "REVENUE", ["JUAL_BIAYA"]],
  ["5101", "Harga Pokok Penjualan", "COGS", ["ITEM_HPP"]],
  ["1302", "Transfer Antar Cabang", "ASSET", ["TR_ANTAR"]],
  ["5201", "Selisih dan Penyesuaian Persediaan", "EXPENSE", ["IM_HPP", "IK_HPP", "OP_HPP"]],
  // keuangan (Modul 9)
  ["3201", "Penyeimbang Saldo Awal", "EQUITY", ["HISTORICAL"]],
  ["3202", "Laba Ditahan", "EQUITY", ["LABATAHAN"]],
  ["3203", "Laba Berjalan", "EQUITY", ["LABAJALAN"]],
  ["4105", "Potongan Pelunasan Hutang", "REVENUE", ["HU_POT"]],
  ["5301", "Potongan Pelunasan Piutang", "EXPENSE", ["PI_POT"]],
  ["4201", "Pendapatan Lain-lain", "REVENUE", []],
  ["5401", "Beban Listrik dan Air", "EXPENSE", []],
  ["5402", "Beban Gaji", "EXPENSE", []],
] as const;

type Harga = { level?: number; minQty?: string; price: string }[];
type Barang = {
  kode: string;
  nama: string;
  jenis: string;
  warna: string;
  bentuk: "botol" | "kotak" | "kantong" | "jasa";
  type?: "GOODS" | "SERVICE" | "ASSEMBLY";
  mode?: "SINGLE" | "BY_QUANTITY" | "BY_LEVEL" | "BY_UNIT";
  satuan?: string;
  harga: Harga;
  dus?: { isi: string; harga?: string };
  modal?: string;
  stok?: string;
  diskon?: string;
  tanpaGambar?: boolean;
  serial?: boolean;
};
const BARANG: Barang[] = [
  {
    kode: "CTH001",
    nama: "Air Mineral 600 ml",
    jenis: "Minuman",
    warna: "#3b82f6",
    bentuk: "botol",
    harga: [{ price: "4000" }],
    dus: { isi: "24" },
    modal: "2500",
    stok: "240",
  },
  {
    kode: "CTH002",
    nama: "Teh Melati Botol 350 ml",
    jenis: "Minuman",
    warna: "#b45309",
    bentuk: "botol",
    harga: [{ price: "5000" }],
    modal: "3200",
    stok: "96",
  },
  {
    kode: "CTH003",
    nama: "Susu Cokelat Kotak 200 ml",
    jenis: "Minuman",
    warna: "#7c4a2d",
    bentuk: "kotak",
    harga: [{ price: "6500" }],
    modal: "4800",
    stok: "60",
    diskon: "5",
  },
  {
    kode: "CTH004",
    nama: "Mi Instan Goreng",
    jenis: "Makanan",
    warna: "#dc2626",
    bentuk: "kantong",
    mode: "BY_QUANTITY",
    harga: [{ price: "3500" }, { minQty: "10", price: "3300" }, { minQty: "40", price: "3100" }],
    modal: "2700",
    stok: "200",
  },
  {
    kode: "CTH005",
    nama: "Beras Pulen 5 kg",
    jenis: "Makanan",
    warna: "#16a34a",
    bentuk: "kantong",
    mode: "BY_LEVEL",
    harga: [{ price: "78000" }, { level: 2, price: "75000" }],
    modal: "69000",
    stok: "30",
  },
  {
    kode: "CTH006",
    nama: "Gula Pasir",
    jenis: "Makanan",
    warna: "#64748b",
    bentuk: "kantong",
    satuan: "kg",
    harga: [{ price: "18000" }],
    modal: "15500",
    stok: "50",
  },
  {
    kode: "CTH007",
    nama: "Biskuit Kelapa",
    jenis: "Makanan",
    warna: "#d97706",
    bentuk: "kotak",
    mode: "BY_UNIT",
    harga: [{ price: "9000" }],
    dus: { isi: "12", harga: "102000" },
    modal: "6800",
    stok: "72",
  },
  {
    kode: "CTH008",
    nama: "Sabun Mandi Batang",
    jenis: "Kebutuhan rumah",
    warna: "#db2777",
    bentuk: "kotak",
    harga: [{ price: "4500" }],
    modal: "3100",
    stok: "80",
  },
  {
    kode: "CTH009",
    nama: "Deterjen Bubuk 800 g",
    jenis: "Kebutuhan rumah",
    warna: "#0891b2",
    bentuk: "kantong",
    harga: [{ price: "21000" }],
    modal: "17000",
    stok: "2",
  },
  {
    kode: "CTH010",
    nama: "Buku Tulis 38 Lembar",
    jenis: "Alat tulis",
    warna: "#7c3aed",
    bentuk: "kotak",
    harga: [{ price: "5500" }],
    modal: "3900",
    stok: "100",
    tanpaGambar: true,
  },
  {
    kode: "CTH011",
    nama: "Jasa Antar Dalam Kota",
    jenis: "Jasa",
    warna: "#475569",
    bentuk: "jasa",
    type: "SERVICE",
    harga: [{ price: "10000" }],
  },
  {
    kode: "CTH012",
    nama: "Paket Sarapan (mi + teh)",
    jenis: "Makanan",
    warna: "#ea580c",
    bentuk: "kotak",
    type: "ASSEMBLY",
    harga: [{ price: "8000" }],
  },
  {
    // tanpa stok awal: naskah peragaan membelinya dulu sambil mengisi nomor seri
    kode: "CTH013",
    nama: "Kipas Angin Meja",
    jenis: "Elektronik",
    warna: "#0f766e",
    bentuk: "kotak",
    harga: [{ price: "185000" }],
    modal: "140000",
    serial: true,
  },
];

const BENTUK = {
  botol:
    '<rect x="82" y="34" width="36" height="24" rx="5"/><path d="M78 62h44c0 18 14 22 14 42v56a12 12 0 0 1-12 12H76a12 12 0 0 1-12-12v-56c0-20 14-24 14-42z"/>',
  kotak: '<rect x="48" y="52" width="104" height="112" rx="10"/>',
  kantong: '<path d="M56 46l12 8 12-8 12 8 12-8 12 8 12-8 12 8 4-4v116l-10 8-12-8-12 8-12-8-12 8-12-8-12 8-10-8z"/>',
  jasa: '<circle cx="100" cy="104" r="56"/>',
};
function gambar(b: Barang): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="#f8fafc"/><g fill="${b.warna}">${BENTUK[b.bentuk]}</g><rect x="66" y="96" width="68" height="34" rx="6" fill="#fff" opacity=".88"/><text x="100" y="121" font-family="Arial" font-size="23" font-weight="bold" text-anchor="middle" fill="${b.warna}">${b.kode.slice(3)}</text></svg>`;
  return sharp(Buffer.from(svg)).webp().toBuffer();
}

async function main() {
  const host = new URL(process.env.DATABASE_URL ?? "").hostname;
  if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(host))
    throw new Error("Data contoh hanya untuk database lokal.");

  const branch = await prisma.branch.findFirstOrThrow({
    where: { active: true, warehouses: { some: { active: true } } },
    orderBy: { id: "asc" },
    include: { warehouses: { where: { active: true }, orderBy: { id: "asc" } } },
  });
  const cab = { id: branch.id, code: branch.code, timezone: branch.timezone };
  const gudang = branch.warehouses[0];

  // gudang kedua dan cabang kedua, untuk mencoba transfer; cabang kedua yang sudah ada dipakai apa adanya
  const kedua =
    (await prisma.branch.findFirst({ where: { active: true, id: { not: branch.id } }, orderBy: { id: "asc" } })) ??
    (await prisma.branch.create({ data: { code: "CTH2", name: "Cabang Contoh" } }));
  await prisma.warehouse.upsert({
    where: { code: "CTHG2" },
    update: {},
    create: { code: "CTHG2", name: "Gudang Toko Contoh", branchId: branch.id },
  });
  await prisma.warehouse.upsert({
    where: { code: "CTHG3" },
    update: {},
    create: { code: "CTHG3", name: "Gudang Cabang Contoh", branchId: kedua.id },
  });

  const akun: Record<string, number> = {};
  for (const [code, name, type, keys] of AKUN) {
    akun[code] = (
      await prisma.account.upsert({
        where: { code },
        update: {},
        create: { code, name, type, isCashBank: ["1100", "1101", "1102"].includes(code) },
      })
    ).id;
    for (const key of keys)
      for (const branchId of [branch.id, kedua.id]) {
        await prisma.accountMapping.upsert({
          where: { branchId_key: { branchId, key } },
          update: {},
          create: { branchId, key, accountId: akun[code] },
        });
      }
  }
  await prisma.bank.upsert({
    where: { name: "Bank Contoh" },
    update: {},
    create: { name: "Bank Contoh", debitAccountId: akun["1102"], creditAccountId: akun["1103"] },
  });
  await prisma.eMoneyProduct.upsert({
    where: { name: "E-Money Contoh" },
    update: {},
    create: { name: "E-Money Contoh", accountId: akun["1104"] },
  });
  for (const [i, [name, rate]] of (
    [
      ["Andi", "1"],
      ["Budi", "1.5"],
      ["Citra", "2"],
      ["Dewi", "1"],
      ["Eka", "0.5"],
    ] as const
  ).entries()) {
    const code = `CTHS${i + 1}`;
    await prisma.salesperson.upsert({ where: { code }, update: {}, create: { code, name, commissionRate: rate } });
  }
  const grosir = await prisma.customerGroup.upsert({
    where: { name: "Grosir Contoh" },
    update: {},
    create: { name: "Grosir Contoh", priceLevel: 2, discount: "3" },
  });
  await prisma.customer.upsert({
    where: { code: "CTHP1" },
    update: {},
    create: { code: "CTHP1", name: "Warung Makmur", phone: "0800000001", groupId: grosir.id },
  });
  await prisma.customer.upsert({
    where: { code: "CTHP2" },
    update: {},
    create: { code: "CTHP2", name: "Ibu Sari", phone: "0800000002" },
  });
  await prisma.customer.upsert({
    where: { code: "CTHP3" },
    update: {},
    create: { code: "CTHP3", name: "Toko Berkah Contoh", phone: "0800000005", creditLimit: "1000000", creditDays: 14 },
  });
  await prisma.supplier.upsert({
    where: { code: "CTHV1" },
    update: {},
    create: { code: "CTHV1", name: "Distributor Minuman Contoh", phone: "0800000003", creditDays: 30 },
  });
  await prisma.supplier.upsert({
    where: { code: "CTHV2" },
    update: {},
    create: { code: "CTHV2", name: "Grosir Sembako Contoh", phone: "0800000004" },
  });

  const satuan = async (name: string) =>
    (await prisma.unit.findFirst({ where: { name: { equals: name, mode: "insensitive" } } })) ??
    prisma.unit.create({ data: { name } });
  const jenis = async (name: string) =>
    (await prisma.category.findFirst({ where: { name: { equals: name, mode: "insensitive" } } })) ??
    prisma.category.create({ data: { name } });

  const id: Record<string, number> = {};
  for (const [i, b] of BARANG.entries()) {
    const ada = await prisma.item.findUnique({ where: { code: b.kode } });
    if (ada) {
      id[b.kode] = ada.id;
      continue;
    }
    const no = String(i + 1).padStart(3, "0");
    const units: { unitId: number; conversion: string; barcode: string; cost: string; prices: { create: Harga } }[] = [
      {
        unitId: (await satuan(b.satuan ?? "pcs")).id,
        conversion: "1",
        barcode: `2000000000${no}`,
        cost: b.modal ?? "0",
        prices: { create: b.harga },
      },
    ];
    if (b.dus)
      units.push({
        unitId: (await satuan("dus")).id,
        conversion: b.dus.isi,
        barcode: `2000000001${no}`,
        cost: String(Number(b.modal) * Number(b.dus.isi)),
        prices: { create: b.dus.harga ? [{ price: b.dus.harga }] : [] },
      });
    const foto = b.tanpaGambar ? null : new Uint8Array(await gambar(b));
    const item = await prisma.item.create({
      data: {
        code: b.kode,
        name: b.nama,
        type: b.type ?? "GOODS",
        priceMode: b.mode ?? "SINGLE",
        costPrice: b.modal ?? "0",
        useSerial: b.serial ?? false,
        discount: b.diskon,
        categoryId: (await jenis(b.jenis)).id,
        units: { create: units },
        ...(foto ? { image: { create: { mime: "image/webp", data: foto } } } : {}),
      },
    });
    id[b.kode] = item.id;
  }
  // supplier utama, dipakai Laporan Penjualan per Supplier; barang lain sengaja dibiarkan tanpa supplier
  for (const [code, kode] of [
    ["CTHV1", ["CTH001", "CTH002", "CTH003"]],
    ["CTHV2", ["CTH004", "CTH005", "CTH006", "CTH007", "CTH008", "CTH009", "CTH010"]],
  ] as const) {
    const supplier = await prisma.supplier.findUniqueOrThrow({ where: { code } });
    await prisma.item.updateMany({
      where: { code: { in: [...kode] }, supplierId: null },
      data: { supplierId: supplier.id },
    });
  }
  await prisma.assemblyPart.createMany({
    data: [
      { assemblyId: id.CTH012, componentId: id.CTH004, qty: "1" },
      { assemblyId: id.CTH012, componentId: id.CTH002, qty: "1" },
    ],
    skipDuplicates: true,
  });
  if (!(await prisma.promo.findFirst({ where: { name: "Promo Contoh Sabun" } }))) {
    await prisma.promo.create({
      data: {
        name: "Promo Contoh Sabun",
        startDate: new Date("2026-12-01"),
        endDate: new Date("2026-12-31"),
        items: { create: { itemId: id.CTH008, discount: "10+5" } },
      },
    });
  }

  // saldo awal lewat mesin stok dan jurnal yang sama dengan layar Saldo Awal
  const note = "Data contoh";
  const pesan = await prisma.$transaction(
    async (tx) => {
      await advisoryLock(tx, "data-contoh");
      if (await tx.stockDocument.findFirst({ where: { type: "OPENING", note, branchId: branch.id } }))
        return "Saldo awal contoh sudah ada, stok tidak ditambah.";
      const isi = BARANG.filter((b) => b.stok);
      const units = await tx.itemUnit.findMany({
        where: { itemId: { in: isi.map((b) => id[b.kode]) }, conversion: 1 },
      });
      const date = new Date();
      const number = await nextNumber(tx, cab, "SA", date);
      await tx.stockDocument.create({
        data: {
          number,
          type: "OPENING",
          status: "POSTED",
          date,
          toWarehouseId: gudang.id,
          note,
          branchId: branch.id,
          lines: {
            create: isi.map((b) => ({
              itemId: id[b.kode],
              itemUnitId: units.find((u) => u.itemId === id[b.kode])!.id,
              qty: b.stok!,
              cost: b.modal!,
            })),
          },
        },
      });
      const r = await postStockIn(tx, {
        branch: cab,
        refType: "OPENING",
        refNo: number,
        date,
        lines: isi.map((b) => ({ itemId: id[b.kode], warehouseId: gudang.id, qty: b.stok!, unitCost: b.modal! })),
      });
      const acc = await itemAccounts(
        tx,
        branch.id,
        r.done.map((d) => d.itemId),
      );
      const { SA_HPP } = await mappedAccounts(tx, branch.id, ["SA_HPP"] as const);
      await postJournal(tx, {
        branch: cab,
        date,
        refType: "OPENING",
        refNo: number,
        note: `Saldo awal item ${number}`,
        lines: [
          ...r.done.map((d) => ({ accountId: acc.get(d.itemId)!.inventory, debit: d.value })),
          { accountId: SA_HPP, credit: r.totalValue },
        ],
      });
      return `Saldo awal ${number} diposting ke gudang ${gudang.code}, nilai ${r.totalValue.toFixed(0)}.`;
    },
    { timeout: 60_000 },
  );
  console.log(
    `Cabang ${branch.name}: ${BARANG.length} item contoh siap. ${pesan} Cabang kedua untuk transfer: ${kedua.name}.`,
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
