// Uji mesin stok Modul 4, Tugas 3 (barang masuk). Data uji berawalan "UJI4" dan dihapus otomatis.
//   npx tsx prisma/uji/test-stok.ts
import "dotenv/config";
import { postStockIn, StockError, verifyBalances, verifyLayers } from "../../src/lib/stock/stock";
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

async function main() {
  await bersihkan();
  const branch = await prisma.branch.findFirstOrThrow({ where: { active: true }, orderBy: { id: "asc" } });
  const lain = await prisma.branch.findFirst({ where: { id: { not: branch.id } } });
  const cab = { id: branch.id, code: branch.code, timezone: branch.timezone };
  const unit = await prisma.unit.create({ data: { name: "UJI4-pcs" } });
  const mkItem = (code: string, type: "GOODS" | "SERVICE" = "GOODS") =>
    prisma.item.create({ data: { code, name: code, type, units: { create: { unitId: unit.id, conversion: "1" } } } });
  const brg = await mkItem("UJI4-BRG");
  const jasa = await mkItem("UJI4-JASA", "SERVICE");
  const gd = await prisma.warehouse.create({ data: { code: "UJI4-GD", name: "Gudang uji", branchId: branch.id } });

  const t1 = new Date("2026-12-01T03:00:00Z");
  const t2 = new Date("2026-12-02T03:00:00Z");
  const msk = (refNo: string, date: Date, qty: string, unitCost: string, itemId = brg.id) =>
    prisma.$transaction((tx) =>
      postStockIn(tx, {
        branch: cab,
        refType: "UJI4",
        refNo,
        date,
        lines: [{ itemId, warehouseId: gd.id, qty, unitCost }],
      }),
    );

  // 1. dua lapisan
  const a = await msk("M-1", t1, "10", "1000");
  await msk("M-2", t2, "10", "1200");
  cek("nilai masuk pertama", a.totalValue.toFixed(2), "10000.00");
  const bal = await prisma.stockBalance.findUniqueOrThrow({
    where: { itemId_warehouseId: { itemId: brg.id, warehouseId: gd.id } },
  });
  cek("saldo = 20", bal.qty.toFixed(4), "20.0000");
  const layers = await prisma.stockLayer.findMany({ where: { itemId: brg.id }, orderBy: { id: "asc" } });
  cek("jumlah lapisan", layers.length, 2);
  cek(
    "lapisan 2: biaya & sisa",
    `${layers[1].unitCost.toFixed(6)}/${layers[1].qtyRemaining.toFixed(4)}`,
    "1200.000000/10.0000",
  );
  const mv = await prisma.stockMovement.findMany({ where: { itemId: brg.id }, orderBy: { id: "asc" } });
  cek(
    "movement: qty, cost, value",
    `${mv[1].qty.toFixed(4)}/${mv[1].cost.toFixed(6)}/${mv[1].value.toFixed(2)}`,
    "10.0000/1200.000000/12000.00",
  );

  // 2. pembulatan nilai
  await msk("M-3", new Date("2026-12-03T03:00:00Z"), "3", "5010.123456");
  const m3 = await prisma.stockMovement.findFirstOrThrow({ where: { refNo: "M-3", itemId: brg.id } });
  cek("3 x 5010.123456 dibulatkan", `${m3.cost.toFixed(6)}/${m3.value.toFixed(2)}`, "5010.123456/15030.37");

  // 3. posting ulang
  const ulang = await msk("M-1", t1, "10", "1000");
  cek("posting ulang: alreadyPosted", ulang.alreadyPosted, true);
  cek(
    "posting ulang: jumlah movement M-1",
    await prisma.stockMovement.count({ where: { refNo: "M-1", itemId: brg.id } }),
    1,
  );
  cek(
    "posting ulang: jumlah lapisan M-1",
    await prisma.stockLayer.count({ where: { refNo: "M-1", itemId: brg.id } }),
    1,
  );

  // 4. serentak
  const hasil = await Promise.all(
    [1, 2, 3, 4, 5].map(() => msk("SERENTAK", new Date("2026-12-04T03:00:00Z"), "7", "100")),
  );
  cek("serentak: yang benar-benar memposting", hasil.filter((h) => !h.alreadyPosted).length, 1);
  cek("serentak: jumlah lapisan", await prisma.stockLayer.count({ where: { refNo: "SERENTAK" } }), 1);

  // 5. gagal di tengah = semua batal
  const sebelum = await prisma.stockMovement.count({ where: { itemId: brg.id } });
  await prisma
    .$transaction(async (tx) => {
      await postStockIn(tx, {
        branch: cab,
        refType: "UJI4",
        refNo: "BATAL",
        date: new Date("2026-12-05T03:00:00Z"),
        lines: [{ itemId: brg.id, warehouseId: gd.id, qty: "4", unitCost: "1" }],
      });
      throw new Error("sengaja gagal");
    })
    .catch(() => undefined);
  cek("rollback: movement tidak bertambah", await prisma.stockMovement.count({ where: { itemId: brg.id } }), sebelum);
  cek("rollback: posting tidak tercatat", await prisma.stockPosting.count({ where: { refNo: "BATAL" } }), 0);

  // 6. penolakan
  await tolak("jasa tidak punya stok", () => msk("T-1", t2, "1", "1", jasa.id), "bukan barang");
  await tolak("qty nol", () => msk("T-2", t2, "0", "1"), "lebih dari nol");
  await tolak("biaya negatif", () => msk("T-3", t2, "1", "-1"), "negatif");
  if (lain) {
    const gl = await prisma.warehouse.create({
      data: { code: "UJI4-GL", name: "Gudang cabang lain", branchId: lain.id },
    });
    await tolak(
      "gudang cabang lain",
      () =>
        prisma.$transaction((tx) =>
          postStockIn(tx, {
            branch: cab,
            refType: "UJI4",
            refNo: "T-5",
            date: t2,
            lines: [{ itemId: brg.id, warehouseId: gl.id, qty: "1", unitCost: "1" }],
          }),
        ),
      "bukan milik cabang",
    );
  } else console.log("LEWAT gudang cabang lain: hanya ada satu cabang");

  // 7. tanggal mundur di bawah pengeluaran (pengeluaran dibuat langsung untuk uji penjaga)
  const keluar = await prisma.stockMovement.create({
    data: {
      itemId: brg.id,
      warehouseId: gd.id,
      date: new Date("2026-12-10T03:00:00Z"),
      qty: "-1",
      cost: "1000",
      value: "-1000",
      refType: "UJI4",
      refNo: "KELUAR",
    },
  });
  await prisma.stockBalance.update({
    where: { itemId_warehouseId: { itemId: brg.id, warehouseId: gd.id } },
    data: { qty: { decrement: 1 } },
  });
  await tolak(
    "tanggal mundur di bawah pengeluaran",
    () => msk("T-6", t2, "1", "1"),
    "rincian biaya KELUAR tidak lengkap",
  );
  await prisma.stockMovement.delete({ where: { id: keluar.id } });
  await prisma.stockBalance.update({
    where: { itemId_warehouseId: { itemId: brg.id, warehouseId: gd.id } },
    data: { qty: { increment: 1 } },
  });

  // 8. pemeriksa konsistensi
  cek("saldo = jumlah movement", JSON.stringify(await verifyBalances(prisma, [brg.id])), "[]");
  cek("sisa lapisan = saldo", JSON.stringify(await verifyLayers(prisma, [brg.id])), "[]");
  await prisma.stockBalance.update({
    where: { itemId_warehouseId: { itemId: brg.id, warehouseId: gd.id } },
    data: { qty: { increment: 1 } },
  });
  cek("pemeriksa mendeteksi saldo rusak", (await verifyBalances(prisma, [brg.id])).length, 1);
  cek("pemeriksa lapisan mendeteksi saldo rusak", (await verifyLayers(prisma, [brg.id])).length, 1);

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
