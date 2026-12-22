// Data uji bersama untuk test-persediaan.ts dan test-persediaan-acak.ts: dua cabang lengkap dengan akun, gudang, dan barang.
import { Prisma } from "../../src/generated/prisma/client";
import { toGeneral, type General } from "../../src/lib/core/app-settings";
import { prisma } from "../../src/lib/core/prisma";
import { savePointRule, type PointRule } from "../../src/lib/points/points";
import type { StockCtx } from "../../src/lib/stock/stock-doc";

type Tx = Prisma.TransactionClient;
const KUNCI = [
  "ITEM_PERS",
  "ITEM_HPP",
  "ITEM_JUAL",
  "IM_HPP",
  "IK_HPP",
  "OP_HPP",
  "KSR_TUNAI",
  "KSR_POT",
  "KSR_PAJAK",
  "BELI_TUNAI",
  "BELI_KREDIT",
  "BELI_PAJAK",
];

export async function bersihkan(P: string) {
  const branch = { code: { startsWith: P } };
  const item = { code: { startsWith: P } };
  const document = { branch };
  const customer = { code: { startsWith: P } };
  const points = { OR: [{ branch }, { customer }] };
  await prisma.pointMovement.deleteMany({ where: { ...points, reversesId: { not: null } } });
  await prisma.pointMovement.deleteMany({ where: points });
  await prisma.pointReward.deleteMany({ where: { itemUnit: { item } } });
  await prisma.serialHistory.deleteMany({ where: { serial: { item } } });
  await prisma.itemSerial.deleteMany({ where: { item } });
  await prisma.cashTransactionLine.deleteMany({ where: { cashTransaction: { branch } } });
  // hasil Edit menunjuk transaksi lama (ON DELETE RESTRICT): lepaskan dulu sebelum dihapus bersama
  await prisma.cashTransaction.updateMany({
    where: { branch, revisedFromId: { not: null } },
    data: { revisedFromId: null },
  });
  await prisma.cashTransaction.deleteMany({ where: { branch } });
  await prisma.depositUsage.deleteMany({ where: { invoiceDocument: { branch } } });
  await prisma.returnOffset.deleteMany({ where: { returnDocument: { branch } } });
  await prisma.documentLineComponent.deleteMany({ where: { documentLine: { document: { branch } } } });
  await prisma.paymentAllocation.deleteMany({ where: { payment: { branch } } });
  await prisma.payment.deleteMany({ where: { branch, reversesId: { not: null } } });
  await prisma.payment.deleteMany({ where: { branch } });
  await prisma.documentSales.deleteMany({ where: { document } });
  await prisma.documentLine.updateMany({ where: { document }, data: { sourceLineId: null } });
  await prisma.documentLine.deleteMany({ where: { document } });
  await prisma.document.updateMany({ where: { branch }, data: { sourceId: null } });
  await prisma.document.deleteMany({ where: { branch } });
  await prisma.stockDocumentLine.deleteMany({ where: { stockDocument: { branch } } });
  await prisma.stockDocument.deleteMany({ where: { branch } });
  await prisma.cashDrawerEntry.deleteMany({ where: { shift: { branch } } });
  await prisma.cashierShift.deleteMany({ where: { branch } });
  await prisma.journalLine.deleteMany({ where: { journal: { branch } } });
  await prisma.journal.deleteMany({ where: { branch, reversesId: { not: null } } });
  await prisma.journal.deleteMany({ where: { branch } });
  const refs = await prisma.stockMovement.findMany({
    where: { item },
    select: { refType: true, refNo: true },
    distinct: ["refType", "refNo"],
  });
  for (const r of refs) await prisma.stockPosting.deleteMany({ where: r });
  await prisma.stockLayerUsage.deleteMany({ where: { movement: { item } } });
  await prisma.stockMovement.deleteMany({ where: { item } });
  await prisma.stockLayer.deleteMany({ where: { item } });
  await prisma.stockBalance.deleteMany({ where: { item } });
  await prisma.itemPrice.deleteMany({ where: { itemUnit: { item } } });
  await prisma.itemUnit.deleteMany({ where: { item } });
  await prisma.assemblyPart.deleteMany({ where: { OR: [{ assembly: item }, { component: item }] } });
  await prisma.item.deleteMany({ where: item });
  await prisma.unit.deleteMany({ where: { name: { startsWith: P } } });
  await prisma.category.deleteMany({ where: { name: { startsWith: P } } });
  await prisma.supplier.deleteMany({ where: { code: { startsWith: P } } });
  await prisma.customer.deleteMany({ where: customer });
  await prisma.bank.deleteMany({ where: { name: { startsWith: P } } });
  await prisma.accountMapping.deleteMany({ where: { branch } });
  await prisma.account.deleteMany({ where: { code: { startsWith: P } } });
  await prisma.numberSequence.deleteMany({ where: { branch } });
  await prisma.warehouse.deleteMany({ where: { branch } });
  const user = { username: { startsWith: P.toLowerCase() } };
  await prisma.session.deleteMany({ where: { user } });
  await prisma.userBranch.deleteMany({ where: { user } });
  await prisma.user.deleteMany({ where: user });
  await prisma.role.deleteMany({ where: { name: { startsWith: P } } });
  await prisma.branch.deleteMany({ where: branch });
}

/** Barang bernomor seri: pcs (harga jual 100.000) dan dus isi 5. */
export async function barangBerseri(P: string, kode = "SN") {
  const [pcs, dus] = [
    await prisma.unit.findFirstOrThrow({ where: { name: `${P}-pcs` } }),
    await prisma.unit.findFirstOrThrow({ where: { name: `${P}-dus` } }),
  ];
  const it = await prisma.item.create({
    data: {
      code: `${P}-${kode}`,
      name: `Barang berseri ${kode}`,
      costPrice: "60000",
      useSerial: true,
      units: {
        create: [
          { unitId: pcs.id, conversion: "1", prices: { create: { price: "100000" } } },
          { unitId: dus.id, conversion: "5" },
        ],
      },
    },
    include: { units: { orderBy: { conversion: "asc" } } },
  });
  return { id: it.id, code: it.code, pcs: it.units[0].id, dus: it.units[1].id };
}
/** Keadaan satu nomor seri, misalnya "IN_STOCK UJI-G1" atau "SOLD -". */
export async function seri(itemId: number, serialNo: string) {
  const s = await prisma.itemSerial.findUnique({
    where: { itemId_serialNo: { itemId, serialNo } },
    include: { warehouse: true },
  });
  return s ? `${s.status} ${s.warehouse?.code ?? "-"}` : "tidak ada";
}

/** Cabang A (gudang 1 dan 2) dan cabang B (gudang 3). Akun persediaan tiap cabang berbeda, TR_ANTAR sama. */
export async function siapkan(P: string) {
  await bersihkan(P);
  const role = await prisma.role.create({ data: { name: P, permissions: [] } });
  const user = await prisma.user.create({
    data: { username: `${P.toLowerCase()}a`, passwordHash: "-", roleId: role.id },
  });
  const antar = (
    await prisma.account.create({ data: { code: `${P}-TR`, name: "Transfer antar cabang", type: "ASSET" } })
  ).id;
  const cabang: { ctx: StockCtx; akun: Record<string, number>; gudang: number[] }[] = [];
  for (const [k, gudang] of [
    ["A", ["1", "2"]],
    ["B", ["3"]],
  ] as const) {
    const b = await prisma.branch.create({ data: { code: P + k, name: `Cabang ${k}` } });
    const akun: Record<string, number> = { TR_ANTAR: antar };
    for (const key of KUNCI)
      akun[key] = (await prisma.account.create({ data: { code: `${P}${k}-${key}`, name: key, type: "ASSET" } })).id;
    await prisma.accountMapping.createMany({
      data: Object.entries(akun).map(([key, accountId]) => ({ branchId: b.id, key, accountId })),
    });
    const g: number[] = [];
    for (const n of gudang)
      g.push((await prisma.warehouse.create({ data: { code: `${P}-G${n}`, name: `Gudang ${n}`, branchId: b.id } })).id);
    cabang.push({
      ctx: { branch: { id: b.id, code: b.code, timezone: b.timezone }, userId: user.id },
      akun,
      gudang: g,
    });
  }
  const pcs = await prisma.unit.create({ data: { name: `${P}-pcs` } });
  const dus = await prisma.unit.create({ data: { name: `${P}-dus` } });
  const barang: { id: number; code: string; pcs: number; dus: number; isi: number }[] = [];
  for (const [k, isi] of [
    ["A", 12],
    ["B", 24],
    ["C", 7],
  ] as const) {
    const it = await prisma.item.create({
      data: {
        code: `${P}-${k}`,
        name: `Barang ${k}`,
        costPrice: "900",
        units: {
          create: [
            { unitId: pcs.id, conversion: "1", prices: { create: { price: "5000" } } },
            { unitId: dus.id, conversion: isi },
          ],
        },
      },
      include: { units: { orderBy: { conversion: "asc" } } },
    });
    barang.push({ id: it.id, code: it.code, pcs: it.units[0].id, dus: it.units[1].id, isi });
  }
  const supplier = (await prisma.supplier.create({ data: { code: `${P}-S`, name: "Supplier uji" } })).id;
  return { A: cabang[0], B: cabang[1], barang, pcs: pcs.id, supplier };
}

export const tx = <T>(fn: (t: Tx) => Promise<T>) => prisma.$transaction(fn, { timeout: 60_000, maxWait: 60_000 });
export const stok = async (itemId: number, warehouseId: number) =>
  (await prisma.stockBalance.findUnique({ where: { itemId_warehouseId: { itemId, warehouseId } } }))?.qty.toString() ??
  "0";
/** Saldo satu akun di satu cabang: debit - kredit. */
export async function saldo(branchId: number, accountId: number) {
  const r = await prisma.journalLine.aggregate({
    _sum: { debit: true, credit: true },
    where: { accountId, journal: { branchId } },
  });
  return new Prisma.Decimal(r._sum.debit ?? 0).sub(r._sum.credit ?? 0).toFixed(2);
}
/** Nilai stok menurut mutasi untuk semua gudang satu cabang. */
export async function nilaiStok(branchId: number) {
  const r = await prisma.stockMovement.aggregate({ _sum: { value: true }, where: { warehouse: { branchId } } });
  return new Prisma.Decimal(r._sum.value ?? 0).toFixed(2);
}

export const hitung = { gagal: 0 };
export function cek(nama: string, hasil: unknown, harapan: unknown) {
  const ok = String(hasil) === String(harapan);
  if (!ok) hitung.gagal++;
  console.log(`${ok ? "OK   " : "GAGAL"} ${nama}: ${hasil}${ok ? "" : ` (seharusnya ${harapan})`}`);
}
export async function tolak(nama: string, fn: () => Promise<unknown>, potongan: string) {
  try {
    await fn();
    hitung.gagal++;
    console.log(`GAGAL ${nama}: seharusnya ditolak`);
  } catch (e) {
    const pesan = e instanceof Error ? e.message : String(e);
    const ok = pesan.includes(potongan);
    if (!ok) hitung.gagal++;
    console.log(`${ok ? "OK   " : "GAGAL"} ${nama}: ${pesan}`);
  }
}

/**
 * Jalankan satu transaksi dengan aturan poin tertentu. Aturan poin berlaku untuk semua cabang, jadi nilainya
 * dikembalikan sebelum transaksi selesai: aturan milik pengguna tidak pernah terlihat berubah.
 */
export const denganPoin = <T>(rule: PointRule, fn: (t: Tx) => Promise<T>): Promise<T> =>
  tx(async (t) => {
    const where = { key: "poin" };
    const old = await t.setting.findUnique({ where });
    await savePointRule(t, rule);
    const hasil = await fn(t);
    if (old) await t.setting.update({ where, data: { value: old.value as Prisma.InputJsonValue } });
    else await t.setting.delete({ where });
    return hasil;
  });

/** Seperti denganPoin, untuk Pengaturan Umum: hanya isian yang disebut yang diganti selama transaksi ini. */
export const denganUmum = <T>(ubah: Partial<General>, fn: (t: Tx) => Promise<T>): Promise<T> =>
  tx(async (t) => {
    const where = { key: "umum" };
    const old = await t.setting.findUnique({ where });
    const value = { ...toGeneral(old?.value), ...ubah };
    await t.setting.upsert({ where, update: { value }, create: { key: "umum", value } });
    const hasil = await fn(t);
    if (old) await t.setting.update({ where, data: { value: old.value as Prisma.InputJsonValue } });
    else await t.setting.delete({ where });
    return hasil;
  });
