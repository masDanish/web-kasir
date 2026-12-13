// Uji hadiah dan tukar poin dengan barang: FIFO, jurnal, nomor seri, batas saldo dan stok, serta pembatalan (Modul 10).
// Cabang uji UJI10T, dihapus otomatis.   npx tsx prisma/uji/test-tukar-poin.ts
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { prisma } from "../../src/lib/core/prisma";
import { adjustPoints, pointBalance } from "../../src/lib/points/points";
import { parseRedeem, postRedeem, saveReward, voidRedeem } from "../../src/lib/points/redeem";
import { verifySerialHistory, verifySerials } from "../../src/lib/stock/serial";
import { postStockIn, verifyBalances, verifyLayers } from "../../src/lib/stock/stock";
import { barangBerseri, bersihkan, cek, hitung, saldo, seri, siapkan, stok, tolak, tx } from "./uji-stok-data";

const P = "UJI10T";

async function main() {
  const d = await siapkan(P);
  const S = await barangBerseri(P);
  const { A, B } = d;
  const { branch } = A.ctx;
  const gudang = A.gudang[0];
  const biasa = d.barang[0];
  const pelanggan = (await prisma.customer.create({ data: { code: `${P}-P`, name: "Pelanggan uji" } })).id;
  const saldoPoin = () => pointBalance(prisma, pelanggan);
  // dua lapisan FIFO: 3 buah @1.000 lalu 7 buah @2.000
  for (const [no, qty, unitCost] of [
    ["M1", "3", "1000"],
    ["M2", "7", "2000"],
  ])
    await tx((t) =>
      postStockIn(t, {
        branch,
        refType: "PURCHASE",
        refNo: `${P}/${no}`,
        date: new Date(),
        lines: [{ itemId: biasa.id, warehouseId: gudang, qty, unitCost }],
      }),
    );
  await tx((t) =>
    postStockIn(t, {
      branch,
      refType: "PURCHASE",
      refNo: `${P}/M3`,
      date: new Date(),
      lines: [{ itemId: S.id, warehouseId: gudang, qty: "2", unitCost: "60000", serials: ["H1", "H2"] }],
    }),
  );

  await tolak(
    "hadiah tanpa poin",
    () => tx((t) => saveReward(t, { itemUnitId: biasa.pcs, points: 0 })),
    "lebih dari 0",
  );
  await tx((t) => saveReward(t, { itemUnitId: biasa.pcs, points: 99 }));
  await tx((t) => saveReward(t, { itemUnitId: biasa.pcs, points: 10 }));
  await tx((t) => saveReward(t, { itemUnitId: S.pcs, points: 50 }));
  cek("hadiah yang sama diganti poinnya", await prisma.pointReward.count({ where: { itemUnitId: biasa.pcs } }), 1);
  await tx((t) =>
    adjustPoints(t, A.ctx, { clientKey: randomUUID(), customerId: pelanggan, points: 150, note: "saldo awal" }),
  );

  type Baris = { itemUnitId: number; qty: number; serials?: string[] };
  const tukar = (lines: Baris[], expectedPoints: number, clientKey: string = randomUUID(), c = A) =>
    tx((t) =>
      postRedeem(
        t,
        c.ctx,
        parseRedeem({ clientKey, customerId: pelanggan, warehouseId: gudang, expectedPoints, lines }),
      ),
    );
  await tolak(
    "poin berbeda dengan server",
    () => tukar([{ itemUnitId: biasa.pcs, qty: 2 }], 1),
    "berubah menjadi 20 poin",
  );
  await tolak(
    "melebihi saldo poin",
    () => tukar([{ itemUnitId: biasa.pcs, qty: 16 }], 160),
    "tersedia 150, diminta 160",
  );
  await tolak("melebihi stok", () => tukar([{ itemUnitId: biasa.pcs, qty: 11 }], 110), "stok di gudang tidak cukup");
  await tolak("bukan hadiah", () => tukar([{ itemUnitId: d.barang[1].pcs, qty: 1 }], 10), "tidak berlaku");
  await tolak(
    "gudang cabang lain",
    () => tukar([{ itemUnitId: biasa.pcs, qty: 1 }], 10, undefined, B),
    "bukan milik cabang ini",
  );
  await tolak("barang berseri tanpa serial", () => tukar([{ itemUnitId: S.pcs, qty: 1 }], 50), "perlu 1 nomor seri");
  cek("penolakan tidak mengubah apa pun", `${await saldoPoin()} ${await stok(biasa.id, gudang)}`, "150 10");

  const kunci = randomUUID();
  const isi = [
    { itemUnitId: biasa.pcs, qty: 4 },
    { itemUnitId: S.pcs, qty: 1, serials: ["H1"] },
  ];
  const r = await tukar(isi, 90, kunci);
  cek("klik ganda: dokumen yang sama", (await tukar(isi, 90, kunci)).number, r.number);
  cek(
    "poin, stok, dan serial",
    `${await saldoPoin()} ${await stok(biasa.id, gudang)} ${await seri(S.id, "H1")}`,
    "60 6 OUT -",
  );
  // 3 x 1.000 + 1 x 2.000 + 60.000
  cek("jurnal: beban FIFO", await saldo(branch.id, A.akun.IK_HPP), "65000.00");
  cek("jurnal: persediaan", await saldo(branch.id, A.akun.ITEM_PERS), "-65000.00");
  await tolak(
    "serial yang sama tidak bisa ditukar lagi",
    () => tukar([{ itemUnitId: S.pcs, qty: 1, serials: ["H1"] }], 50),
    "H1 sudah keluar",
  );
  await tolak(
    "cabang lain tidak bisa membatalkan",
    () => tx((t) => voidRedeem(t, B.ctx, r.id, "uji")),
    "tidak ditemukan",
  );
  await tx((t) => voidRedeem(t, A.ctx, r.id, "uji"));
  cek(
    "dibatalkan: semua kembali",
    `${await saldoPoin()} ${await stok(biasa.id, gudang)} ${await seri(S.id, "H1")} ${await saldo(branch.id, A.akun.IK_HPP)}`,
    `150 10 IN_STOCK ${P}-G1 0.00`,
  );
  await tolak("dibatalkan dua kali", () => tx((t) => voidRedeem(t, A.ctx, r.id, "uji")), "sudah dibatalkan");

  // dua petugas menukar poin pelanggan yang sama: saldo 150 hanya cukup untuk satu
  const hasil = await Promise.allSettled([1, 2].map(() => tukar([{ itemUnitId: biasa.pcs, qty: 8 }], 80)));
  cek("bersamaan", `${hasil.filter((h) => h.status === "fulfilled").length} ${await saldoPoin()}`, "1 70");
  const ids = [biasa.id, S.id];
  cek(
    "stok, lapisan, dan serial konsisten",
    (await verifyBalances(prisma, ids)).length +
      (await verifyLayers(prisma, ids)).length +
      (await verifySerials(prisma, ids)).length +
      (await verifySerialHistory(prisma, ids)).length,
    0,
  );
}

main()
  .finally(() => bersihkan(P))
  .then(() => console.log(hitung.gagal ? `${hitung.gagal} GAGAL` : "SEMUA LULUS"))
  .finally(() => prisma.$disconnect());
