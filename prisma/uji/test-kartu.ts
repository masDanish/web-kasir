// Uji Kartu Stok Modul 4, Tugas 9. Data uji berawalan "UJI4" dan dihapus otomatis.
//   npx tsx prisma/uji/test-kartu.ts
import "dotenv/config";
import { postStockIn, postStockOut } from "../../src/lib/stock/stock";
import { addDays, loadStockCard, refLabel } from "../../src/lib/stock/stock-card";
import { prisma } from "../../src/lib/core/prisma";

let gagal = 0;
function cek(nama: string, hasil: unknown, harapan: unknown) {
  const a = String(hasil);
  const b = String(harapan);
  const ok = a === b;
  if (!ok) gagal++;
  console.log(`${ok ? "OK   " : "GAGAL"} ${nama}: ${a}${ok ? "" : ` (seharusnya ${b})`}`);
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
const ringkas = (
  rows: { balanceQty: { toFixed(n: number): string }; balanceValue: { toFixed(n: number): string } }[],
) => rows.map((r) => `${r.balanceQty.toFixed(0)}/${r.balanceValue.toFixed(0)}`).join(" ");

async function main() {
  await bersihkan();
  const branch = await prisma.branch.findFirstOrThrow({ where: { active: true }, orderBy: { id: "asc" } });
  const lain = await prisma.branch.findFirst({ where: { id: { not: branch.id } } });
  const cab = { id: branch.id, code: branch.code, timezone: branch.timezone };
  const unit = await prisma.unit.create({ data: { name: "UJI4-pcs" } });
  const g1 = await prisma.warehouse.create({ data: { code: "UJI4-G1", name: "Gudang 1", branchId: branch.id } });
  const g2 = await prisma.warehouse.create({ data: { code: "UJI4-G2", name: "Gudang 2", branchId: branch.id } });
  const item = await prisma.item.create({
    data: { code: "UJI4-K", name: "UJI4-K", costPrice: "0", units: { create: { unitId: unit.id, conversion: "1" } } },
  });

  const masuk = (refNo: string, date: Date, wh: number, qty: string, unitCost: string) =>
    prisma.$transaction((tx) =>
      postStockIn(tx, {
        branch: cab,
        refType: "UJI4",
        refNo,
        date,
        lines: [{ itemId: item.id, warehouseId: wh, qty, unitCost }],
      }),
    );
  const keluar = (refNo: string, date: Date, wh: number, qty: string) =>
    prisma.$transaction((tx) =>
      postStockOut(tx, {
        branch: cab,
        refType: "UJI4",
        refNo,
        date,
        lines: [{ itemId: item.id, warehouseId: wh, qty }],
      }),
    );

  await masuk("K-1", hari(1), g1.id, "10", "1000");
  await masuk("K-2", hari(2), g1.id, "10", "1200");
  await keluar("K-J1", hari(3), g1.id, "15");
  await masuk("K-3", hari(10), g1.id, "5", "1500");
  await masuk("K-4", hari(4), g2.id, "3", "100");

  const dasar = { itemId: item.id, branchId: branch.id, warehouseId: null as number | null };

  // 1. seluruh riwayat, semua gudang (urut tanggal lalu id)
  const semua = await loadStockCard({ ...dasar, from: null, toExclusive: null });
  cek("semua: jumlah baris", semua.rows.length, 5);
  cek("semua: urutan transaksi", semua.rows.map((r) => r.refNo).join(","), "K-1,K-2,K-J1,K-4,K-3");
  cek("semua: saldo berjalan qty/nilai", ringkas(semua.rows), "10/10000 20/22000 5/6000 8/6300 13/13800");
  cek("semua: saldo akhir", `${semua.closing.qty.toFixed(0)}/${semua.closing.value.toFixed(0)}`, "13/13800");
  cek("semua: saldo tersimpan sama", `${semua.consistent}/${semua.stored.toFixed(0)}`, "true/13");

  // 2. pengeluaran: nilai FIFO dan kolom keluar
  const jual = semua.rows.find((r) => r.refNo === "K-J1")!;
  cek(
    "jual: keluar, nilai, biaya rata-rata",
    `${jual.qtyOut.toFixed(0)}/${jual.qtyIn.toFixed(0)}/${jual.value.toFixed(0)}/${jual.cost.toFixed(2)}`,
    "15/0/-16000/1066.67",
  );

  // 3. per gudang
  const sat = await loadStockCard({ ...dasar, warehouseId: g1.id, from: null, toExclusive: null });
  cek("gudang 1: baris dan saldo", `${sat.rows.length}/${sat.closing.qty.toFixed(0)}`, "4/10");
  const dua = await loadStockCard({ ...dasar, warehouseId: g2.id, from: null, toExclusive: null });
  cek("gudang 2: baris dan saldo", `${dua.rows.length}/${dua.closing.qty.toFixed(0)}`, "1/3");

  // 4. periode: saldo awal dari pergerakan sebelum tanggal awal
  const periode = await loadStockCard({ ...dasar, warehouseId: g1.id, from: hari(3), toExclusive: hari(10) });
  cek("periode 3..9: saldo awal", `${periode.opening.qty.toFixed(0)}/${periode.opening.value.toFixed(0)}`, "20/22000");
  cek("periode 3..9: baris", periode.rows.map((r) => r.refNo).join(","), "K-J1");
  cek("periode 3..9: saldo akhir", `${periode.closing.qty.toFixed(0)}/${periode.closing.value.toFixed(0)}`, "5/6000");
  const kosong = await loadStockCard({ ...dasar, warehouseId: g1.id, from: hari(11), toExclusive: hari(20) });
  cek(
    "periode kosong: saldo awal = akhir",
    `${kosong.rows.length}/${kosong.opening.qty.toFixed(0)}/${kosong.closing.qty.toFixed(0)}`,
    "0/10/10",
  );
  cek(
    "batas atas eksklusif",
    (await loadStockCard({ ...dasar, from: hari(1), toExclusive: hari(2) })).rows.map((r) => r.refNo).join(","),
    "K-1",
  );

  // 5. pembatasan baris
  const potong = await loadStockCard({ ...dasar, from: null, toExclusive: null, limit: 2 });
  cek("limit 2: dipotong", `${potong.rows.length}/${potong.truncated}`, "2/true");

  // 6. batas cabang
  if (lain) {
    const gl = await prisma.warehouse.create({
      data: { code: "UJI4-GL", name: "Gudang cabang lain", branchId: lain.id },
    });
    await prisma.stockMovement.create({
      data: {
        itemId: item.id,
        warehouseId: gl.id,
        date: hari(5),
        qty: "7",
        cost: "1",
        value: "7",
        refType: "UJI4",
        refNo: "K-LAIN",
      },
    });
    await prisma.stockBalance.create({ data: { itemId: item.id, warehouseId: gl.id, qty: "7" } });
    const dalam = await loadStockCard({ ...dasar, from: null, toExclusive: null });
    cek(
      "cabang lain tidak ikut",
      `${dalam.rows.some((r) => r.refNo === "K-LAIN")}/${dalam.closing.qty.toFixed(0)}`,
      "false/13",
    );
    const dipaksa = await loadStockCard({ ...dasar, warehouseId: gl.id, from: null, toExclusive: null });
    cek("gudang cabang lain diminta langsung: kosong", dipaksa.rows.length, 0);
  } else console.log("LEWAT batas cabang: hanya ada satu cabang");

  // 7. pemeriksa konsistensi menangkap saldo rusak
  await prisma.stockBalance.update({
    where: { itemId_warehouseId: { itemId: item.id, warehouseId: g1.id } },
    data: { qty: { increment: 1 } },
  });
  const rusak = await loadStockCard({ ...dasar, from: null, toExclusive: null });
  cek("saldo rusak terdeteksi", rusak.consistent, false);

  // 8. pembantu tampilan
  cek("addDays akhir bulan", addDays("2026-12-31", 1), "2027-01-01");
  cek("addDays format salah", addDays("31-12-2026", 1), null);
  cek(
    "label transaksi",
    `${refLabel("SALE")}|${refLabel("SALE_VOID")}|${refLabel("XYZ")}`,
    "Penjualan|Batal penjualan|XYZ",
  );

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
