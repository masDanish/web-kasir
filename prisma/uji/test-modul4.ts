// Uji akhir Modul 4: lima skenario penerimaan modul + pemeriksaan konsistensi seluruh database.
// Data uji berawalan "UJI4" dan dihapus otomatis (sebelum dan sesudah).
//   npx tsx prisma/uji/test-modul4.ts
import "dotenv/config";
import { JournalError, postJournal, reverseJournal } from "../../src/lib/accounting/journal";
import { itemAccounts } from "../../src/lib/stock/stock-journal";
import { postStockIn, postStockOut, StockError, verifyBalances, verifyLayers } from "../../src/lib/stock/stock";
import { loadStockCard } from "../../src/lib/stock/stock-card";
import { voidStock } from "../../src/lib/stock/stock-return";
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
  const js = await prisma.journal.findMany({ where: { refType: { startsWith: "UJI4" } }, select: { id: true } });
  const jid = js.map((j) => j.id);
  const pembalik = (await prisma.journal.findMany({ where: { reversesId: { in: jid } }, select: { id: true } })).map(
    (j) => j.id,
  );
  const semua = [...new Set([...jid, ...pembalik])];
  await prisma.journalLine.deleteMany({ where: { journalId: { in: semua } } });
  await prisma.journal.deleteMany({ where: { id: { in: pembalik } } });
  await prisma.journal.deleteMany({ where: { id: { in: jid } } });
  await prisma.stockLayerUsage.deleteMany({ where: { movement: { itemId: { in: ids } } } });
  await prisma.stockMovement.deleteMany({ where: { itemId: { in: ids } } });
  await prisma.stockLayer.deleteMany({ where: { itemId: { in: ids } } });
  await prisma.stockBalance.deleteMany({ where: { itemId: { in: ids } } });
  await prisma.stockPosting.deleteMany({ where: { refType: { startsWith: "UJI4" } } });
  await prisma.itemUnit.deleteMany({ where: { itemId: { in: ids } } });
  await prisma.item.deleteMany({ where: { id: { in: ids } } });
  await prisma.warehouse.deleteMany({ where: { code: { startsWith: "UJI4" } } });
  await prisma.unit.deleteMany({ where: { name: { startsWith: "UJI4" } } });
  await prisma.account.deleteMany({ where: { code: { startsWith: "UJI4" } } });
}

const hari = (n: number) => new Date(Date.UTC(2026, 11, n, 3, 0, 0));

async function main() {
  await bersihkan();
  const branch = await prisma.branch.findFirstOrThrow({ where: { active: true }, orderBy: { id: "asc" } });
  const cab = { id: branch.id, code: branch.code, timezone: branch.timezone };
  const unit = await prisma.unit.create({ data: { name: "UJI4-pcs" } });
  const gd = await prisma.warehouse.create({ data: { code: "UJI4-GD", name: "Gudang uji", branchId: branch.id } });
  const pers = await prisma.account.create({ data: { code: "UJI4-PERS", name: "Persediaan uji", type: "ASSET" } });
  const hpp = await prisma.account.create({ data: { code: "UJI4-HPP", name: "HPP uji", type: "COGS" } });
  const modal = await prisma.account.create({ data: { code: "UJI4-MODAL", name: "Modal uji", type: "EQUITY" } });
  const grup = await prisma.account.create({
    data: { code: "UJI4-GRUP", name: "Grup uji", type: "COGS", isGroup: true },
  });
  const mk = (code: string, costPrice: string) =>
    prisma.item.create({
      data: {
        code,
        name: code,
        costPrice,
        inventoryAccountId: pers.id,
        cogsAccountId: hpp.id,
        units: { create: { unitId: unit.id, conversion: "1" } },
      },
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
  // penjualan: stok keluar + jurnal HPP di satu transaksi (seperti yang akan dilakukan modul Penjualan)
  const jual = (refNo: string, date: Date, itemId: number, qty: string, akunHpp = hpp.id) =>
    prisma.$transaction(async (tx) => {
      const r = await postStockOut(tx, {
        branch: cab,
        refType: "UJI4S",
        refNo,
        date,
        lines: [{ itemId, warehouseId: gd.id, qty }],
      });
      if (!r.alreadyPosted) {
        await postJournal(tx, {
          branch: cab,
          date,
          refType: "UJI4S",
          refNo,
          lines: [
            { accountId: akunHpp, debit: r.totalCost },
            { accountId: pers.id, credit: r.totalCost },
          ],
        });
      }
      return r;
    });
  const saldo = async (itemId: number) =>
    (
      await prisma.stockBalance.findUnique({ where: { itemId_warehouseId: { itemId, warehouseId: gd.id } } })
    )?.qty.toFixed(4) ?? "0.0000";
  const lapisan = async (itemId: number) =>
    (await prisma.stockLayer.findMany({ where: { itemId }, orderBy: { id: "asc" } }))
      .map((l) => `${l.qtyRemaining.toFixed(0)}@${l.unitCost.toFixed(0)}`)
      .join(" ");
  const konsisten = async (nama: string, itemId: number) => {
    cek(`${nama}: saldo = jumlah movement`, JSON.stringify(await verifyBalances(prisma, [itemId])), "[]");
    cek(`${nama}: sisa lapisan = saldo`, JSON.stringify(await verifyLayers(prisma, [itemId])), "[]");
  };

  console.log("--- Uji 1: 10 @1.000 lalu 10 @1.200, jual 15");
  const A = await mk("UJI4-A", "0");
  await masuk("A-1", hari(1), A.id, "10", "1000");
  await masuk("A-2", hari(2), A.id, "10", "1200");
  const a = await jual("A-J1", hari(3), A.id, "15");
  cek("HPP penjualan", a.totalCost.toFixed(2), "16000.00");
  cek("sisa", `${await saldo(A.id)} ${await lapisan(A.id)}`, "5.0000 0@1000 5@1200");
  await konsisten("A", A.id);

  console.log("--- Uji 2: harga pokok master 5.000; beli 10 @5.010, jual 5, beli 10 @5.100, jual 15");
  const B = await mk("UJI4-B", "5000");
  await masuk("B-1", hari(1), B.id, "10", "5010");
  const b1 = await jual("B-J1", hari(2), B.id, "5");
  await masuk("B-2", hari(3), B.id, "10", "5100");
  const b2 = await jual("B-J2", hari(4), B.id, "15");
  cek("HPP penjualan pertama", b1.totalCost.toFixed(2), "25050.00");
  cek("HPP penjualan kedua", b2.totalCost.toFixed(2), "76050.00");
  await konsisten("B", B.id);

  console.log("--- Uji 3: setelah stok habis, jual 5 lagi");
  const b3 = await jual("B-J3", hari(5), B.id, "5");
  cek("HPP", b3.totalCost.toFixed(2), "25000.00");
  cek("stok", await saldo(B.id), "-5.0000");
  await konsisten("B", B.id);

  console.log("--- Uji 4: dua penjualan serentak");
  const C = await mk("UJI4-C", "700");
  await masuk("C-1", hari(1), C.id, "10", "1000");
  const [c1, c2] = await Promise.all([jual("C-J1", hari(2), C.id, "8"), jual("C-J2", hari(2), C.id, "8")]);
  const dariLapisan = await prisma.stockLayerUsage.aggregate({
    _sum: { qty: true },
    where: { layerId: { not: null }, movement: { itemId: C.id } },
  });
  cek("total diambil dari lapisan (tepat 10, tidak terpakai dua kali)", dariLapisan._sum.qty!.toFixed(4), "10.0000");
  cek("sisa lapisan", await lapisan(C.id), "0@1000");
  cek("stok", await saldo(C.id), "-6.0000");
  cek("total HPP dua penjualan (10 @1.000 + 6 @700)", c1.totalCost.add(c2.totalCost).toFixed(2), "14200.00");
  await konsisten("C", C.id);

  console.log("--- Uji 5: gagal membuat jurnal, stok ikut batal");
  const E = await mk("UJI4-E", "0");
  await masuk("E-1", hari(1), E.id, "10", "1000");
  let pesan = "";
  try {
    await jual("E-J1", hari(2), E.id, "4", grup.id);
  } catch (e) {
    pesan = e instanceof JournalError ? e.message : String(e);
  }
  cek("jurnal ditolak (akun induk)", pesan.includes("akun induk"), true);
  cek("stok tidak berubah", `${await saldo(E.id)} ${await lapisan(E.id)}`, "10.0000 10@1000");
  cek("tidak ada movement keluar", await prisma.stockMovement.count({ where: { itemId: E.id, qty: { lt: 0 } } }), 0);
  cek("tidak ada catatan posting", await prisma.stockPosting.count({ where: { refNo: "E-J1" } }), 0);
  cek("tidak ada jurnal", await prisma.journal.count({ where: { refNo: "E-J1" } }), 0);
  await konsisten("E", E.id);

  console.log("--- Butir fitur: Saldo Awal Item (lapisan pertama + jurnal) lalu void");
  const F = await mk("UJI4-F", "0");
  const acc = await prisma.$transaction((tx) => itemAccounts(tx, branch.id, [F.id]));
  cek("akun persediaan item dari item", acc.get(F.id)!.inventory === pers.id, true);
  const so = await prisma.$transaction(async (tx) => {
    const r = await postStockIn(tx, {
      branch: cab,
      refType: "UJI4O",
      refNo: "SA-1",
      date: hari(1),
      lines: [{ itemId: F.id, warehouseId: gd.id, qty: "48", unitCost: "1000" }],
    });
    await postJournal(tx, {
      branch: cab,
      date: hari(1),
      refType: "UJI4O",
      refNo: "SA-1",
      lines: [
        { accountId: pers.id, debit: r.totalValue },
        { accountId: modal.id, credit: r.totalValue },
      ],
    });
    return r;
  });
  cek("saldo awal: nilai", so.totalValue.toFixed(2), "48000.00");
  cek("saldo awal: lapisan pertama", `${await saldo(F.id)} ${await lapisan(F.id)}`, "48.0000 48@1000");
  const f1 = await jual("F-J1", hari(2), F.id, "10");
  cek("penjualan dari saldo awal memakai biaya saldo awal", f1.totalCost.toFixed(2), "10000.00");
  const kartu = await loadStockCard({
    itemId: F.id,
    branchId: branch.id,
    warehouseId: gd.id,
    from: null,
    toExclusive: null,
  });
  cek(
    "kartu stok: baris, saldo akhir, konsisten",
    `${kartu.rows.length}/${kartu.closing.qty.toFixed(0)}/${kartu.consistent}`,
    "2/38/true",
  );
  try {
    await prisma.$transaction(async (tx) => {
      await voidStock(tx, { branch: cab, refType: "UJI4O", refNo: "SA-1", date: hari(3) });
    });
    cek("void saldo awal yang sudah terpakai ditolak", "tidak ditolak", "ditolak");
  } catch (e) {
    cek("void saldo awal yang sudah terpakai ditolak", e instanceof StockError, true);
  }
  await prisma.$transaction(async (tx) => {
    await voidStock(tx, { branch: cab, refType: "UJI4S", refNo: "F-J1", date: hari(3) });
    await reverseJournal(tx, { branch: cab, date: hari(3), refType: "UJI4S", refNo: "F-J1" });
  });
  await prisma.$transaction(async (tx) => {
    await voidStock(tx, { branch: cab, refType: "UJI4O", refNo: "SA-1", date: hari(4) });
    await reverseJournal(tx, { branch: cab, date: hari(4), refType: "UJI4O", refNo: "SA-1" });
  });
  cek("void penjualan lalu saldo awal: stok 0", await saldo(F.id), "0.0000");
  await konsisten("F", F.id);

  console.log("--- Pemeriksaan seluruh database (termasuk data asli Anda)");
  cek("StockBalance = jumlah StockMovement, semua item", JSON.stringify(await verifyBalances(prisma)), "[]");
  cek("sisa lapisan = max(saldo, 0), semua item", JSON.stringify(await verifyLayers(prisma)), "[]");
  const tidakSeimbang = await prisma.$queryRaw<{ number: string; d: string; c: string }[]>`
    SELECT j."number", SUM(l."debit")::text AS d, SUM(l."credit")::text AS c
    FROM "Journal" j JOIN "JournalLine" l ON l."journalId" = j."id"
    GROUP BY j."id", j."number" HAVING SUM(l."debit") <> SUM(l."credit")`;
  cek("semua jurnal seimbang", JSON.stringify(tidakSeimbang), "[]");
  const tanpaBaris = await prisma.journal.count({ where: { lines: { none: {} } } });
  cek("tidak ada jurnal tanpa baris", tanpaBaris, 0);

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
