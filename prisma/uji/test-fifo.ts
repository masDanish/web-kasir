// Uji FIFO Modul 4, Tugas 4 (barang keluar). Data uji berawalan "UJI4" dan dihapus otomatis.
//   npx tsx prisma/uji/test-fifo.ts
import "dotenv/config";
import { postStockIn, postStockOut, StockError, verifyBalances, verifyLayers } from "../../src/lib/stock/stock";
import { prisma } from "../../src/lib/core/prisma";

let gagal = 0;
function cek(nama: string, hasil: unknown, harapan: unknown) {
  const a = String(hasil);
  const b = String(harapan);
  const ok = a === b;
  if (!ok) gagal++;
  console.log(`${ok ? "OK   " : "GAGAL"} ${nama}: ${a}${ok ? "" : ` (seharusnya ${b})`}`);
}
async function tolak(nama: string, fn: () => Promise<unknown>, potongan: string) {
  try {
    await fn();
    gagal++;
    console.log(`GAGAL ${nama}: seharusnya ditolak`);
  } catch (e) {
    const pesan = e instanceof StockError ? e.message : `BUKAN StockError: ${String(e)}`;
    const ok = e instanceof StockError && pesan.includes(potongan);
    if (!ok) gagal++;
    console.log(`${ok ? "OK   " : "GAGAL"} ${nama}: ${pesan}`);
  }
}

async function bersihkan() {
  const items = await prisma.item.findMany({ where: { code: { startsWith: "UJI4" } }, select: { id: true } });
  const ids = items.map((i) => i.id);
  await prisma.stockLayerUsage.deleteMany({ where: { movement: { itemId: { in: ids } } } });
  await prisma.stockMovement.deleteMany({ where: { itemId: { in: ids } } });
  await prisma.stockLayer.deleteMany({ where: { itemId: { in: ids } } });
  await prisma.stockBalance.deleteMany({ where: { itemId: { in: ids } } });
  await prisma.stockPosting.deleteMany({ where: { refType: { startsWith: "UJI4" } } });
  await prisma.itemUnit.deleteMany({ where: { itemId: { in: ids } } });
  await prisma.item.deleteMany({ where: { id: { in: ids } } });
  await prisma.warehouse.deleteMany({ where: { code: { startsWith: "UJI4" } } });
  await prisma.unit.deleteMany({ where: { name: { startsWith: "UJI4" } } });
}

const hari = (n: number) => new Date(Date.UTC(2026, 11, n, 3, 0, 0));

async function main() {
  await bersihkan();
  const branch = await prisma.branch.findFirstOrThrow({ where: { active: true }, orderBy: { id: "asc" } });
  const cab = { id: branch.id, code: branch.code, timezone: branch.timezone };
  const unit = await prisma.unit.create({ data: { name: "UJI4-pcs" } });
  const gd = await prisma.warehouse.create({ data: { code: "UJI4-GD", name: "Gudang uji", branchId: branch.id } });
  const mk = (code: string, costPrice: string, type: "GOODS" | "SERVICE" = "GOODS") =>
    prisma.item.create({
      data: { code, name: code, type, costPrice, units: { create: { unitId: unit.id, conversion: "1" } } },
    });

  const masuk = (refNo: string, date: Date, itemId: number, qty: string, unitCost: string) =>
    prisma.$transaction((tx) =>
      postStockIn(tx, {
        branch: cab,
        refType: "UJI4",
        refNo,
        date,
        lines: [{ itemId, warehouseId: gd.id, qty, unitCost }],
      }),
    );
  const keluar = (refNo: string, date: Date, itemId: number, qty: string) =>
    prisma.$transaction((tx) =>
      postStockOut(tx, { branch: cab, refType: "UJI4", refNo, date, lines: [{ itemId, warehouseId: gd.id, qty }] }),
    );
  const saldo = async (itemId: number) =>
    (
      await prisma.stockBalance.findUniqueOrThrow({ where: { itemId_warehouseId: { itemId, warehouseId: gd.id } } })
    ).qty.toFixed(4);
  const konsisten = async (nama: string, itemId: number) => {
    cek(`${nama}: saldo = jumlah movement`, JSON.stringify(await verifyBalances(prisma, [itemId])), "[]");
    cek(`${nama}: sisa lapisan = saldo`, JSON.stringify(await verifyLayers(prisma, [itemId])), "[]");
  };

  // ---- Uji modul 1: 10 @1.000 lalu 10 @1.200, jual 15 -> HPP 16.000, sisa 5 @1.200
  const A = await mk("UJI4-A", "0");
  await masuk("A-1", hari(1), A.id, "10", "1000");
  await masuk("A-2", hari(2), A.id, "10", "1200");
  const a = await keluar("A-J1", hari(3), A.id, "15");
  cek("A: HPP jual 15", a.totalCost.toFixed(2), "16000.00");
  cek("A: stok", await saldo(A.id), "5.0000");
  const la = await prisma.stockLayer.findMany({ where: { itemId: A.id }, orderBy: { id: "asc" } });
  cek(
    "A: sisa lapisan 1 dan 2",
    `${la[0].qtyRemaining.toFixed(4)} / ${la[1].qtyRemaining.toFixed(4)}`,
    "0.0000 / 5.0000",
  );
  cek("A: sisa 5 @1.200", la[1].unitCost.toFixed(6), "1200.000000");
  const ua = await prisma.stockLayerUsage.findMany({ where: { movement: { refNo: "A-J1" } }, orderBy: { id: "asc" } });
  cek(
    "A: pemakaian lapisan",
    ua.map((u) => `${u.qty.toFixed(0)}@${u.unitCost.toFixed(0)}`).join(" + "),
    "10@1000 + 5@1200",
  );
  const ma = await prisma.stockMovement.findFirstOrThrow({ where: { refNo: "A-J1" } });
  cek(
    "A: movement qty/cost/value",
    `${ma.qty.toFixed(4)}/${ma.cost.toFixed(6)}/${ma.value.toFixed(2)}`,
    "-15.0000/1066.666667/-16000.00",
  );
  await konsisten("A", A.id);

  // ---- Uji modul 2: harga pokok master 5.000; beli 10 @5.010, jual 5, beli 10 @5.100, jual 15 -> 76.050
  const B = await mk("UJI4-B", "5000");
  await masuk("B-1", hari(1), B.id, "10", "5010");
  const b1 = await keluar("B-J1", hari(2), B.id, "5");
  cek("B: HPP jual pertama", b1.totalCost.toFixed(2), "25050.00");
  await masuk("B-2", hari(3), B.id, "10", "5100");
  const b2 = await keluar("B-J2", hari(4), B.id, "15");
  cek("B: HPP jual kedua", b2.totalCost.toFixed(2), "76050.00");
  cek("B: stok habis", await saldo(B.id), "0.0000");
  await konsisten("B", B.id);

  // ---- Uji modul 3: setelah habis, jual 5 lagi -> HPP 25.000, stok -5
  const b3 = await keluar("B-J3", hari(5), B.id, "5");
  cek("B: HPP saat stok habis", b3.totalCost.toFixed(2), "25000.00");
  cek("B: bagian tanpa lapisan", b3.done[0].shortageQty.toFixed(4), "5.0000");
  cek("B: stok minus", await saldo(B.id), "-5.0000");
  const ub = await prisma.stockLayerUsage.findFirstOrThrow({ where: { movement: { refNo: "B-J3" } } });
  cek("B: layerId kosong, biaya master", `${ub.layerId}/${ub.unitCost.toFixed(2)}`, "null/5000.00");
  await konsisten("B", B.id);

  // ---- Uji modul 4: keluar serentak, lapisan tidak terpakai dua kali
  const C = await mk("UJI4-C", "777");
  await masuk("C-1", hari(1), C.id, "10", "1000");
  const hasil = await Promise.all([1, 2, 3, 4, 5].map((n) => keluar(`C-J${n}`, hari(2), C.id, "4")));
  const dariLapisan = await prisma.stockLayerUsage.aggregate({
    _sum: { qty: true },
    where: { layerId: { not: null }, movement: { itemId: C.id } },
  });
  const tanpaLapisan = await prisma.stockLayerUsage.aggregate({
    _sum: { qty: true },
    where: { layerId: null, movement: { itemId: C.id } },
  });
  cek("C: total diambil dari lapisan", dariLapisan._sum.qty!.toFixed(4), "10.0000");
  cek("C: total tanpa lapisan", tanpaLapisan._sum.qty!.toFixed(4), "10.0000");
  const lc = await prisma.stockLayer.findFirstOrThrow({ where: { itemId: C.id } });
  cek("C: sisa lapisan tidak negatif", lc.qtyRemaining.toFixed(4), "0.0000");
  cek("C: stok", await saldo(C.id), "-10.0000");
  cek(
    "C: total HPP 5 penjualan",
    hasil.reduce((s, h) => s + Number(h.totalCost), 0).toFixed(2),
    (10 * 1000 + 10 * 777).toFixed(2),
  );
  await konsisten("C", C.id);

  // ---- jumlah pecahan
  const E = await mk("UJI4-E", "0");
  await masuk("E-1", hari(1), E.id, "3", "100");
  const e1 = await keluar("E-J1", hari(2), E.id, "1.5");
  const e2 = await keluar("E-J2", hari(3), E.id, "1.5");
  cek(
    "E: pecahan",
    `${e1.totalCost.toFixed(2)}/${e2.totalCost.toFixed(2)}/${await saldo(E.id)}`,
    "150.00/150.00/0.0000",
  );
  await konsisten("E", E.id);

  // ---- posting ulang
  const ulang = await keluar("A-J1", hari(3), A.id, "15");
  cek("posting ulang: alreadyPosted", ulang.alreadyPosted, true);
  cek("posting ulang: stok A tetap", await saldo(A.id), "5.0000");
  cek("posting ulang: movement A-J1", await prisma.stockMovement.count({ where: { refNo: "A-J1" } }), 1);

  // ---- gagal di tengah = semua batal
  const sebelum = await prisma.stockLayer.findFirstOrThrow({ where: { itemId: A.id, qtyRemaining: { gt: 0 } } });
  await prisma
    .$transaction(async (tx) => {
      await postStockOut(tx, {
        branch: cab,
        refType: "UJI4",
        refNo: "A-BATAL",
        date: hari(4),
        lines: [{ itemId: A.id, warehouseId: gd.id, qty: "2" }],
      });
      throw new Error("sengaja gagal");
    })
    .catch(() => undefined);
  const sesudah = await prisma.stockLayer.findUniqueOrThrow({ where: { id: sebelum.id } });
  cek("rollback: sisa lapisan kembali", sesudah.qtyRemaining.toFixed(4), sebelum.qtyRemaining.toFixed(4));
  cek("rollback: stok kembali", await saldo(A.id), "5.0000");
  cek("rollback: movement tidak ada", await prisma.stockMovement.count({ where: { refNo: "A-BATAL" } }), 0);

  // ---- penolakan
  const J = await mk("UJI4-JASA", "0", "SERVICE");
  await tolak("jasa tidak punya stok", () => keluar("X-1", hari(9), J.id, "1"), "bukan barang");
  await tolak("qty nol", () => keluar("X-2", hari(9), A.id, "0"), "lebih dari nol");
  await tolak("tanggal mundur", () => keluar("X-3", hari(1), A.id, "1"), "hitung ulang FIFO");

  await bersihkan();
  console.log("Data uji dihapus.");
  console.log(gagal === 0 ? "SEMUA LULUS" : `${gagal} GAGAL`);
  process.exitCode = gagal === 0 ? 0 : 1;
}

main()
  .catch(async (e) => {
    console.error(e);
    await bersihkan().catch(() => undefined);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
