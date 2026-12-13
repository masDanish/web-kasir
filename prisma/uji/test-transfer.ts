// Uji transfer gudang Modul 4, Tugas 7. Data uji berawalan "UJI4" dan dihapus otomatis.
//   npx tsx prisma/uji/test-transfer.ts
import "dotenv/config";
import { postStockIn, postStockOut, verifyBalances, verifyLayers } from "../../src/lib/stock/stock";
import { voidStock } from "../../src/lib/stock/stock-return";
import { postStockTransfer } from "../../src/lib/stock/stock-transfer";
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
    const pesan = e instanceof Error ? e.message : String(e);
    const ok = pesan.includes(potongan);
    if (!ok) gagal++;
    console.log(`${ok ? "OK   " : "GAGAL"} ${nama}: ${pesan}`);
  }
}

async function bersihkan() {
  const items = await prisma.item.findMany({ where: { code: { startsWith: "UJI4" } }, select: { id: true } });
  const ids = items.map((i) => i.id);
  const js = await prisma.journal.findMany({ where: { refType: { startsWith: "UJI4" } }, select: { id: true } });
  const jid = js.map((j) => j.id);
  await prisma.journalLine.deleteMany({ where: { journalId: { in: jid } } });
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
  const lain = await prisma.branch.findFirst({ where: { id: { not: branch.id } } });
  const cab = { id: branch.id, code: branch.code, timezone: branch.timezone };
  const unit = await prisma.unit.create({ data: { name: "UJI4-pcs" } });
  const g1 = await prisma.warehouse.create({ data: { code: "UJI4-G1", name: "Gudang 1", branchId: branch.id } });
  const g2 = await prisma.warehouse.create({ data: { code: "UJI4-G2", name: "Gudang 2", branchId: branch.id } });
  const pers = await prisma.account.create({ data: { code: "UJI4-PERS", name: "Persediaan uji", type: "ASSET" } });
  const hpp = await prisma.account.create({ data: { code: "UJI4-HPP", name: "HPP uji", type: "COGS" } });
  const mk = (code: string, costPrice: string, type: "GOODS" | "SERVICE" = "GOODS") =>
    prisma.item.create({
      data: {
        code,
        name: code,
        type,
        costPrice,
        inventoryAccountId: pers.id,
        cogsAccountId: hpp.id,
        units: { create: { unitId: unit.id, conversion: "1" } },
      },
    });

  const masuk = (refNo: string, date: Date, itemId: number, wh: number, qty: string, unitCost: string) =>
    prisma.$transaction((tx) =>
      postStockIn(tx, {
        branch: cab,
        refType: "UJI4",
        refNo,
        date,
        lines: [{ itemId, warehouseId: wh, qty, unitCost }],
      }),
    );
  const keluar = (refNo: string, date: Date, itemId: number, wh: number, qty: string) =>
    prisma.$transaction((tx) =>
      postStockOut(tx, { branch: cab, refType: "UJI4", refNo, date, lines: [{ itemId, warehouseId: wh, qty }] }),
    );
  const transfer = (refNo: string, date: Date, itemId: number, dari: number, ke: number, qty: string) =>
    prisma.$transaction((tx) =>
      postStockTransfer(tx, {
        branch: cab,
        refType: "UJI4T",
        refNo,
        date,
        lines: [{ itemId, fromWarehouseId: dari, toWarehouseId: ke, qty }],
      }),
    );
  const saldo = async (itemId: number, wh: number) =>
    (await prisma.stockBalance.findUnique({ where: { itemId_warehouseId: { itemId, warehouseId: wh } } }))?.qty.toFixed(
      4,
    ) ?? "0.0000";
  const lapisan = async (itemId: number, wh: number) =>
    (await prisma.stockLayer.findMany({ where: { itemId, warehouseId: wh }, orderBy: { id: "asc" } }))
      .map((l) => `${l.qtyRemaining.toFixed(0)}@${l.unitCost.toFixed(0)}/${l.date.getUTCDate()}`)
      .join(" ");
  const konsisten = async (nama: string, itemId: number) => {
    cek(`${nama}: saldo = jumlah movement`, JSON.stringify(await verifyBalances(prisma, [itemId])), "[]");
    cek(`${nama}: sisa lapisan = saldo`, JSON.stringify(await verifyLayers(prisma, [itemId])), "[]");
  };

  // ---- 1. biaya dan tanggal lapisan ikut terbawa
  const X = await mk("UJI4-X", "0");
  await masuk("X-1", hari(1), X.id, g1.id, "10", "1000");
  await masuk("X-2", hari(2), X.id, g1.id, "10", "1200");
  const x = await transfer("X-T1", hari(3), X.id, g1.id, g2.id, "15");
  cek("X: nilai keluar dari asal", x.done[0].totalCost.toFixed(2), "16000.00");
  cek("X: gudang asal", `${await saldo(X.id, g1.id)} ${await lapisan(X.id, g1.id)}`, "5.0000 0@1000/1 5@1200/2");
  cek(
    "X: gudang tujuan membawa biaya dan tanggal",
    `${await saldo(X.id, g2.id)} ${await lapisan(X.id, g2.id)}`,
    "15.0000 10@1000/1 5@1200/2",
  );
  const jx = await keluar("X-J1", hari(4), X.id, g2.id, "12");
  cek("X: jual 12 di tujuan memakai biaya asal", jx.totalCost.toFixed(2), "12400.00");
  await konsisten("X", X.id);
  cek("X: tidak ada jurnal transfer", await prisma.journal.count({ where: { refType: { startsWith: "UJI4T" } } }), 0);

  // ---- 2. tanggal asal lebih tua dari lapisan yang sudah ada di tujuan
  const Y = await mk("UJI4-Y", "0");
  await masuk("Y-1", hari(1), Y.id, g1.id, "5", "100");
  await masuk("Y-2", hari(2), Y.id, g2.id, "5", "300");
  await transfer("Y-T1", hari(3), Y.id, g1.id, g2.id, "5");
  const jy = await keluar("Y-J1", hari(4), Y.id, g2.id, "5");
  cek("Y: lapisan kiriman (tanggal 1) dipakai lebih dulu", jy.totalCost.toFixed(2), "500.00");
  await konsisten("Y", Y.id);

  // ---- 3. gudang asal tidak punya stok (minus)
  const Z = await mk("UJI4-Z", "400");
  const z = await transfer("Z-T1", hari(3), Z.id, g1.id, g2.id, "3");
  cek(
    "Z: nilai memakai harga pokok master",
    `${z.done[0].totalCost.toFixed(2)}/${z.done[0].shortageQty.toFixed(4)}`,
    "1200.00/3.0000",
  );
  cek(
    "Z: asal minus, tujuan menerima",
    `${await saldo(Z.id, g1.id)} / ${await saldo(Z.id, g2.id)}`,
    "-3.0000 / 3.0000",
  );
  await konsisten("Z", Z.id);

  // ---- 4. barang kiriman menutup stok minus di tujuan
  const W = await mk("UJI4-W", "100");
  await keluar("W-J1", hari(1), W.id, g2.id, "2");
  await masuk("W-1", hari(2), W.id, g1.id, "5", "150");
  const w = await transfer("W-T1", hari(3), W.id, g1.id, g2.id, "5");
  cek("W: penyesuaian penutupan", w.totalAdjustment.toFixed(2), "100.00");
  cek("W: tujuan", `${await saldo(W.id, g2.id)} ${await lapisan(W.id, g2.id)}`, "3.0000 3@150/2");
  const jw = await prisma.journal.findFirst({
    where: { refType: "UJI4T_SELISIH", refNo: "W-T1" },
    include: { lines: { include: { account: true } } },
  });
  cek(
    "W: jurnal selisih",
    jw?.lines
      .map((l) => `${l.account.code} D${l.debit.toFixed(2)} K${l.credit.toFixed(2)}`)
      .sort()
      .join(" | "),
    "UJI4-HPP D100.00 K0.00 | UJI4-PERS D0.00 K100.00",
  );
  await konsisten("W", W.id);

  // ---- 5. void transfer
  const V = await mk("UJI4-V", "0");
  await masuk("V-1", hari(1), V.id, g1.id, "10", "1000");
  await transfer("V-T1", hari(2), V.id, g1.id, g2.id, "4");
  await prisma.$transaction((tx) => voidStock(tx, { branch: cab, refType: "UJI4T", refNo: "V-T1", date: hari(3) }));
  cek("V: void: asal kembali", `${await saldo(V.id, g1.id)} ${await lapisan(V.id, g1.id)}`, "10.0000 10@1000/1");
  cek("V: void: tujuan kosong", `${await saldo(V.id, g2.id)}`, "0.0000");
  await konsisten("V", V.id);

  const U = await mk("UJI4-U", "0");
  await masuk("U-1", hari(1), U.id, g1.id, "10", "1000");
  await transfer("U-T1", hari(2), U.id, g1.id, g2.id, "4");
  await keluar("U-J1", hari(3), U.id, g2.id, "1");
  await tolak(
    "U: void transfer yang barangnya sudah terpakai di tujuan",
    () => prisma.$transaction((tx) => voidStock(tx, { branch: cab, refType: "UJI4T", refNo: "U-T1", date: hari(4) })),
    "sudah terpakai",
  );
  cek("U: gudang asal tidak berubah", await saldo(U.id, g1.id), "6.0000");
  cek("U: gudang tujuan tidak berubah", await saldo(U.id, g2.id), "3.0000");
  await konsisten("U", U.id);

  // ---- 6. posting ulang dan penolakan
  const ulang = await transfer("X-T1", hari(3), X.id, g1.id, g2.id, "15");
  cek("posting ulang: alreadyPosted", `${ulang.alreadyPosted}/${await saldo(X.id, g1.id)}`, "true/5.0000");
  await tolak("gudang sama", () => transfer("E-1", hari(9), X.id, g1.id, g1.id, "1"), "tidak boleh sama");
  await tolak("jumlah nol", () => transfer("E-2", hari(9), X.id, g1.id, g2.id, "0"), "lebih dari nol");
  const J = await mk("UJI4-JASA", "0", "SERVICE");
  await tolak("jasa tidak punya stok", () => transfer("E-3", hari(9), J.id, g1.id, g2.id, "1"), "bukan barang");
  if (lain) {
    const gl = await prisma.warehouse.create({
      data: { code: "UJI4-GL", name: "Gudang cabang lain", branchId: lain.id },
    });
    await tolak("tujuan di cabang lain", () => transfer("E-4", hari(9), X.id, g1.id, gl.id, "1"), "bukan milik cabang");
  } else console.log("LEWAT tujuan di cabang lain: hanya ada satu cabang");

  // ---- 7. gagal di tengah = kedua gudang batal
  const R = await mk("UJI4-R", "0");
  await masuk("R-1", hari(1), R.id, g1.id, "10", "1000");
  await prisma
    .$transaction(async (tx) => {
      await postStockTransfer(tx, {
        branch: cab,
        refType: "UJI4T",
        refNo: "R-T1",
        date: hari(2),
        lines: [{ itemId: R.id, fromWarehouseId: g1.id, toWarehouseId: g2.id, qty: "4" }],
      });
      throw new Error("sengaja gagal");
    })
    .catch(() => undefined);
  cek("rollback: asal dan tujuan", `${await saldo(R.id, g1.id)} / ${await saldo(R.id, g2.id)}`, "10.0000 / 0.0000");
  cek("rollback: posting tidak tercatat", await prisma.stockPosting.count({ where: { refNo: "R-T1" } }), 0);
  await konsisten("R", R.id);

  // ---- 8. dua transfer berlawanan arah serentak (tanpa deadlock)
  const Q = await mk("UJI4-Q", "0");
  await masuk("Q-1", hari(1), Q.id, g1.id, "10", "100");
  await masuk("Q-2", hari(1), Q.id, g2.id, "10", "100");
  const hasil = await Promise.all([
    transfer("Q-T1", hari(3), Q.id, g1.id, g2.id, "3"),
    transfer("Q-T2", hari(3), Q.id, g2.id, g1.id, "2"),
  ]);
  cek(
    "Q: dua arah serentak berhasil",
    hasil.every((h) => !h.alreadyPosted),
    true,
  );
  cek("Q: saldo", `${await saldo(Q.id, g1.id)} / ${await saldo(Q.id, g2.id)}`, "9.0000 / 11.0000");
  await konsisten("Q", Q.id);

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
