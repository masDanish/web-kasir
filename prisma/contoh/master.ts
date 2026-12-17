// Barang, promo, poin, bank, dan data perusahaan contoh untuk prisma/data-transaksi.ts. Yang sudah diisi pemilik tidak diubah.
import sharp from "sharp"; // ikut terpasang bersama Next.js
import { prisma } from "../../src/lib/core/prisma";
import { savePointRule } from "../../src/lib/points/points";
import { saveReward } from "../../src/lib/points/redeem";
import { BARANG } from "./barang";
import { isiPihak } from "./pihak";

const WARNA = ["#2563eb", "#b45309", "#16a34a", "#dc2626", "#7c3aed", "#0891b2", "#db2777", "#475569"];
async function gambar(n: number, nama: string) {
  const w = WARNA[n % WARNA.length];
  const kata = nama.split(" ").slice(0, 2);
  const inisial = kata.map((x) => x[0].toUpperCase()).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="#f8fafc"/><rect x="40" y="36" width="120" height="132" rx="16" fill="${w}"/><rect x="56" y="76" width="88" height="52" rx="8" fill="#fff" opacity=".9"/><text x="100" y="114" font-family="Arial" font-size="34" font-weight="bold" text-anchor="middle" fill="${w}">${inisial}</text></svg>`;
  return { mime: "image/webp", data: new Uint8Array(await sharp(Buffer.from(svg)).webp().toBuffer()) };
}

const PERUSAHAAN = {
  name: "Toko Contoh Sejahtera",
  address: "Jl. Contoh No. 1, Wonosobo",
  phone: "0800-000-000",
  fax: "",
  taxNumber: "0099988877766001",
  nitku: "",
  pkpDate: "2025-01-02",
};

const tgl = (s: string) => new Date(`${s}T00:00:00Z`);
const sama = (name: string) => ({ where: { name: { equals: name, mode: "insensitive" as const } } });

async function isiBarang(pemasok: Record<string, number>) {
  const satuan: Record<string, number> = {};
  const jenis: Record<string, number> = {};
  const merek: Record<string, number> = {};
  for (const x of BARANG) {
    for (const name of [x.satuan, "dus"])
      satuan[name] ??= ((await prisma.unit.findFirst(sama(name))) ?? (await prisma.unit.create({ data: { name } }))).id;
    const j = { name: x.jenis };
    jenis[j.name] ??= (
      (await prisma.category.findFirst(sama(j.name))) ?? (await prisma.category.create({ data: j }))
    ).id;
    const m = { name: x.merek };
    merek[m.name] ??= ((await prisma.brand.findFirst(sama(m.name))) ?? (await prisma.brand.create({ data: m }))).id;
  }
  for (const [i, x] of BARANG.entries()) {
    const no = String(101 + i);
    const dasar = {
      unitId: satuan[x.satuan],
      conversion: "1",
      barcode: `2000000000${no}`,
      cost: String(x.modal),
      salesCommission: String(x.komisi ?? 0),
      prices: { create: [{ price: String(x.harga) }, ...(x.grosir ? [{ level: 2, price: String(x.grosir) }] : [])] },
    };
    const dus = x.isi && {
      unitId: satuan.dus,
      conversion: String(x.isi),
      barcode: `2000000001${no}`,
      cost: String(x.modal * x.isi),
    };
    await prisma.item.create({
      data: {
        code: x.kode,
        name: x.nama,
        costPrice: String(x.modal),
        useSerial: x.serial ?? false,
        minStock: String(x.serial ? 2 : x.laku * 3),
        rack: `R${1 + (i % 6)}-${1 + (i % 4)}`,
        priceMode: x.grosir ? "BY_LEVEL" : "SINGLE",
        categoryId: jenis[x.jenis],
        brandId: merek[x.merek],
        supplierId: pemasok[x.pemasok],
        image: { create: await gambar(i, x.nama) },
        units: { create: dus ? [dasar, dus] : [dasar] },
      },
    });
  }
  const semua = await prisma.item.findMany({ where: { code: { startsWith: "CTH" } }, include: { units: true } });
  const item = Object.fromEntries(
    semua.map((i) => {
      const pcs = i.units.find((u) => u.conversion.eq(1))!.id;
      return [i.code, { id: i.id, pcs, dus: i.units.find((u) => u.id !== pcs)?.id }];
    }),
  );
  return { item, jenis, merek };
}

/** awal dan bulanIni: "YYYY-MM-DD", tanggal 1 bulan lalu dan tanggal 1 bulan ini. */
export async function isiMaster(akun: Record<string, number>, awal: string, bulanIni: string) {
  if (!(await prisma.setting.findUnique({ where: { key: "company" } })))
    await prisma.setting.create({
      data: { key: "company", value: { ...PERUSAHAAN, activatedAt: new Date().toISOString() } },
    });
  const bank1 = await prisma.bank.findFirstOrThrow({ where: { name: "Bank Contoh" } });
  const bank2 = await prisma.bank.upsert({
    where: { name: "Bank Contoh Dua" },
    update: {},
    create: { name: "Bank Contoh Dua", debitAccountId: akun["1110"], creditAccountId: akun["1103"] },
  });
  const dompet = await prisma.eMoneyProduct.findFirstOrThrow({ where: { name: "E-Money Contoh" } });
  const pihak = await isiPihak();
  const { item, jenis, merek } = await isiBarang(pihak.pemasok);
  await prisma.groupDiscount.createMany({
    data: [
      { itemId: item.CTH128.id, groupId: pihak.grup["Langganan Contoh"], minQty: "5", discount: "3" },
      { itemId: item.CTH107.id, groupId: pihak.grup["Grosir Contoh"], minQty: "24", discount: "2" },
    ],
  });

  const endDate = tgl(`${bulanIni.slice(0, 4)}-12-31`);
  await prisma.promo.create({
    data: {
      name: "Promo Contoh Camilan Akhir Pekan",
      startDate: tgl(awal),
      endDate,
      weekdays: [6, 0],
      items: { create: { categoryId: jenis["Makanan ringan"], discount: "5" } },
    },
  });
  await prisma.promo.create({
    data: {
      name: "Promo Contoh Kinclong Hemat",
      startDate: tgl(bulanIni),
      endDate,
      weekdays: [],
      items: { create: { brandId: merek.Kinclong, discountAmount: "1000" } },
    },
  });
  await prisma.$transaction(async (t) => {
    await savePointRule(t, { active: true, earnPer: "10000", payValue: "100", validDays: 365 });
    await saveReward(t, { itemUnitId: item.CTH124.pcs, points: 60 });
    await saveReward(t, { itemUnitId: item.CTH101.pcs, points: 75 });
  });
  return { ...pihak, bank1, bank2, dompet, item };
}
