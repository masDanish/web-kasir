// Akun, supplier, pelanggan, wilayah, grup, dan sales contoh untuk prisma/data-transaksi.ts. Semua nama dan NPWP karangan.
import { STARTER_ACCOUNTS } from "../../src/lib/accounting/starter-accounts";
import { prisma } from "../../src/lib/core/prisma";

const AKUN_TAMBAHAN = [
  { code: "1110", name: "Bank Contoh Dua", type: "ASSET", cash: true, keys: [] },
  { code: "1201", name: "Peralatan Toko", type: "ASSET", keys: [] },
  { code: "1202", name: "Akumulasi Penyusutan Peralatan", type: "ASSET", keys: [] },
  { code: "3102", name: "Modal Pemilik", type: "EQUITY", keys: [] },
  { code: "5404", name: "Beban Sewa", type: "EXPENSE", keys: [] },
  { code: "5405", name: "Beban Penyusutan", type: "EXPENSE", keys: [] },
  { code: "5406", name: "Beban Perlengkapan", type: "EXPENSE", keys: [] },
] as const;

/** Akun awal, akun tambahan, dan Setting Perkiraan yang masih kosong di semua cabang. Yang sudah diatur tidak diubah. */
export async function isiAkun(branchIds: number[]): Promise<Record<string, number>> {
  const akun: Record<string, number> = {};
  for (const a of [...STARTER_ACCOUNTS, ...AKUN_TAMBAHAN]) {
    const { code, name, type } = a;
    const isCashBank = "cash" in a && a.cash === true;
    const create = { code, name, type, isCashBank };
    akun[code] = (await prisma.account.upsert({ where: { code }, update: {}, create })).id;
    for (const key of a.keys)
      for (const branchId of branchIds)
        await prisma.accountMapping.upsert({
          where: { branchId_key: { branchId, key } },
          update: {},
          create: { branchId, key, accountId: akun[code] },
        });
  }
  return akun;
}

const SUPPLIER = [
  ["CTHV3", "CV Lereng Kopi Contoh", "Temanggung", "Jawa Tengah", 21],
  ["CTHV4", "PT Sembako Raya Contoh", "Semarang", "Jawa Tengah", 14],
  ["CTHV5", "UD Camilan Jaya Contoh", "Magelang", "Jawa Tengah", 14],
  ["CTHV6", "PT Rumah Bersih Contoh", "Yogyakarta", "DI Yogyakarta", 30],
  ["CTHV7", "Toko Elektronik dan ATK Contoh", "Surakarta", "Jawa Tengah", 30],
] as const;

// kode, nama, kota, wilayah, grup, termin, limit, sales, NPWP karangan
const PELANGGAN = [
  ["CTHP4", "Toko Sumber Rejeki", "Wonosobo", "Kertek", "Grosir Contoh", 14, "0", "CTHS1", "0011122233344001"],
  ["CTHP5", "Warung Bu Tini", "Wonosobo", "Kertek", "Grosir Contoh", 7, "8000000", "CTHS1", ""],
  ["CTHP6", "Minimarket Amanah", "Wonosobo", "Mojotengah", "Grosir Contoh", 30, "0", "CTHS2", "0011122233344002"],
  ["CTHP7", "Kantin SMK Contoh", "Wonosobo", "Mojotengah", "Langganan Contoh", 14, "6000000", "CTHS2", ""],
  ["CTHP8", "Katering Dapur Sehat", "Temanggung", "Parakan", "Langganan Contoh", 14, "0", "CTHS3", "0011122233344003"],
  ["CTHP9", "Koperasi Karyawan Contoh", "Temanggung", "Parakan", "Grosir Contoh", 30, "0", "CTHS3", "0011122233344004"],
  ["CTHP10", "Kafe Teras Kebun", "Bandung", "Bandung Kota", "Langganan Contoh", 14, "10000000", "CTHS6", ""],
  ["CTHP11", "Toko Maju Bersama", "Bandung", "Bandung Kota", "Grosir Contoh", 21, "0", "CTHS6", ""],
  ["CTHP12", "Pak Hendra", "Wonosobo", "Kertek", "Anggota Contoh", 0, "0", "", ""],
  ["CTHP13", "Ibu Ratna", "Wonosobo", "Mojotengah", "Anggota Contoh", 0, "0", "", ""],
  ["CTHP14", "Mas Yoga", "Temanggung", "Parakan", "Anggota Contoh", 0, "0", "", ""],
  ["CTHP15", "Teh Lilis", "Bandung", "Bandung Kota", "Anggota Contoh", 0, "0", "", ""],
] as const;

const SALES = [
  { code: "CTHS6", name: "Fajar", commissionSystem: "SALE_PRICE", commissionRate: "1" },
  { code: "CTHS7", name: "Gita", commissionSystem: "ITEM" },
  {
    code: "CTHS8",
    name: "Hadi",
    commissionSystem: "INVOICE_TOTAL",
    commissionByAmount: true,
    commissionAmount: "5000",
  },
] as const;

export async function isiPihak() {
  const grup: Record<string, number> = {};
  for (const [name, discount] of [
    ["Grosir Contoh", "3"],
    ["Langganan Contoh", "2"],
    ["Anggota Contoh", "1"],
  ])
    grup[name] = (await prisma.customerGroup.upsert({ where: { name }, update: {}, create: { name, discount } })).id;

  const wilayah: Record<string, number> = {};
  for (const [induk, anak] of [
    ["Kedu", ["Kertek", "Mojotengah", "Parakan"]],
    ["Priangan", ["Bandung Kota"]],
  ] as const) {
    const p = await prisma.region.create({ data: { name: induk } });
    for (const name of anak) wilayah[name] = (await prisma.region.create({ data: { name, parentId: p.id } })).id;
  }

  for (const s of SALES)
    await prisma.salesperson.upsert({ where: { code: s.code }, update: {}, create: { ...s, phone: "0800000100" } });
  const sales = Object.fromEntries((await prisma.salesperson.findMany()).map((s) => [s.code, s.id]));

  for (const [i, [code, name, city, province, creditDays]] of SUPPLIER.entries()) {
    const address = `Jl. Contoh ${i + 10}, ${city}`;
    const create = { code, name, city, province, creditDays, address, phone: `08000001${i}0`, country: "Indonesia" };
    await prisma.supplier.upsert({ where: { code }, update: {}, create });
  }
  const pemasok = Object.fromEntries((await prisma.supplier.findMany()).map((s) => [s.code, s.id]));

  for (const [i, [code, name, city, reg, g, creditDays, creditLimit, s, npwp]] of PELANGGAN.entries())
    await prisma.customer.upsert({
      where: { code },
      update: {},
      create: {
        code,
        name,
        city,
        creditDays,
        creditLimit,
        regionId: wilayah[reg],
        groupId: grup[g],
        phone: `08000002${String(i).padStart(2, "0")}`,
        address: `Jl. Contoh ${i + 30}, ${city}`,
        salespersonId: s ? sales[s] : null,
        taxNumber: npwp || null,
        ...(code === "CTHP8" && { discountType: "GROUP_INVOICE" as const }),
        ...(code === "CTHP5" && { maxDebtDays: 45 }),
      },
    });
  const pelanggan = Object.fromEntries((await prisma.customer.findMany()).map((c) => [c.code, c]));
  return { grup, sales, pemasok, pelanggan };
}
