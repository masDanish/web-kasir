// Uji void dan retur Modul 4, Tugas 6. Data uji berawalan "UJI4" dan dihapus otomatis.
//   npx tsx prisma/uji/test-void.ts
import "dotenv/config";
import { postStockIn, postStockOut, verifyBalances, verifyLayers } from "../../src/lib/stock/stock";
import { postStockReturn, voidStock } from "../../src/lib/stock/stock-return";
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
  const cab = { id: branch.id, code: branch.code, timezone: branch.timezone };
  const unit = await prisma.unit.create({ data: { name: "UJI4-pcs" } });
  const gd = await prisma.warehouse.create({ data: { code: "UJI4-GD", name: "Gudang uji", branchId: branch.id } });
  const pers = await prisma.account.create({ data: { code: "UJI4-PERS", name: "Persediaan uji", type: "ASSET" } });
  const hpp = await prisma.account.create({ data: { code: "UJI4-HPP", name: "HPP uji", type: "COGS" } });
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
  const keluar = (refNo: string, date: Date, itemId: number, qty: string) =>
    prisma.$transaction((tx) =>
      postStockOut(tx, { branch: cab, refType: "UJI4", refNo, date, lines: [{ itemId, warehouseId: gd.id, qty }] }),
    );
  const batal = (refNo: string, date: Date) =>
    prisma.$transaction((tx) => voidStock(tx, { branch: cab, refType: "UJI4", refNo, date }));
  const retur = (refNo: string, date: Date, itemId: number, qty: string, sumber: string) =>
    prisma.$transaction((tx) =>
      postStockReturn(tx, {
        branch: cab,
        refType: "UJI4R",
        refNo,
        date,
        lines: [{ itemId, warehouseId: gd.id, qty, sourceRefType: "UJI4", sourceRefNo: sumber }],
      }),
    );
  const saldo = async (itemId: number) =>
    (
      await prisma.stockBalance.findUniqueOrThrow({ where: { itemId_warehouseId: { itemId, warehouseId: gd.id } } })
    ).qty.toFixed(4);
  const sisa = async (itemId: number) =>
    (await prisma.stockLayer.findMany({ where: { itemId }, orderBy: { id: "asc" } }))
      .map((l) => l.qtyRemaining.toFixed(0))
      .join(",");
  const jurnal = async (refType: string, refNo: string) => {
    const j = await prisma.journal.findFirst({
      where: { refType, refNo },
      include: { lines: { include: { account: true } } },
    });
    if (!j) return "tidak ada";
    return j.lines
      .map((l) => `${l.account.code} D${l.debit.toFixed(2)} K${l.credit.toFixed(2)}`)
      .sort()
      .join(" | ");
  };
  const konsisten = async (nama: string, itemId: number) => {
    cek(`${nama}: saldo = jumlah movement`, JSON.stringify(await verifyBalances(prisma, [itemId])), "[]");
    cek(`${nama}: sisa lapisan = saldo`, JSON.stringify(await verifyLayers(prisma, [itemId])), "[]");
  };

  // ---- 1. void barang masuk yang utuh
  const P = await mk("UJI4-P", "0");
  await masuk("P-1", hari(1), P.id, "10", "1000");
  const p1 = await batal("P-1", hari(2));
  cek("P: void barang masuk", p1.alreadyVoided, false);
  cek("P: stok 0", await saldo(P.id), "0.0000");
  cek("P: lapisan habis", await sisa(P.id), "0");
  await konsisten("P", P.id);
  const p2 = await batal("P-1", hari(2));
  cek(
    "P: void ulang tidak menggandakan",
    `${p2.alreadyVoided}/${await prisma.stockMovement.count({ where: { itemId: P.id } })}`,
    "true/2",
  );
  await tolak("P: posting ulang dokumen yang di-void", () => masuk("P-1", hari(3), P.id, "10", "1000"), "dibatalkan");

  // ---- 2. void barang masuk yang sudah terpakai
  const Q = await mk("UJI4-Q", "0");
  await masuk("Q-1", hari(1), Q.id, "10", "1000");
  await keluar("Q-J1", hari(2), Q.id, "3");
  await tolak("Q: void barang masuk yang terpakai", () => batal("Q-1", hari(3)), "sudah terpakai");
  cek("Q: stok tidak berubah", await saldo(Q.id), "7.0000");
  cek(
    "Q: dokumen tidak ditandai void",
    (await prisma.stockPosting.findUniqueOrThrow({ where: { refType_refNo: { refType: "UJI4", refNo: "Q-1" } } }))
      .voidedAt,
    null,
  );

  // ---- 3. void penjualan: kembali dengan biaya asal
  const A = await mk("UJI4-A", "0");
  await masuk("A-1", hari(1), A.id, "10", "1000");
  await masuk("A-2", hari(2), A.id, "10", "1200");
  await keluar("A-J1", hari(3), A.id, "15");
  const a1 = await batal("A-J1", hari(4));
  cek("A: nilai dikembalikan", a1.restoredValue.toFixed(2), "16000.00");
  cek("A: selisih HPP", a1.adjustment.toFixed(2), "0.00");
  cek("A: stok kembali", await saldo(A.id), "20.0000");
  await konsisten("A", A.id);
  const a2 = await keluar("A-J2", hari(5), A.id, "15");
  cek("A: jual lagi, urutan FIFO terjaga", a2.totalCost.toFixed(2), "16000.00");

  // ---- 4. void penjualan yang kekurangannya belum tertutup
  const F = await mk("UJI4-F", "5000");
  await keluar("F-J1", hari(1), F.id, "5");
  const f1 = await batal("F-J1", hari(2));
  cek("F: nilai dikembalikan", f1.restoredValue.toFixed(2), "25000.00");
  cek("F: stok kembali 0", await saldo(F.id), "0.0000");
  const f2 = await masuk("F-B1", hari(3), F.id, "10", "5100");
  cek(
    "F: kekurangan yang dibatalkan tidak ditutup lagi",
    `${f2.done[0].coveredQty.toFixed(4)}/${f2.totalAdjustment.toFixed(2)}`,
    "0.0000/0.00",
  );
  cek("F: lapisan utuh", await sisa(F.id), "10");
  await konsisten("F", F.id);

  // ---- 5. void penjualan yang kekurangannya sudah tertutup
  const G = await mk("UJI4-G", "5000");
  await keluar("G-J1", hari(1), G.id, "5");
  await masuk("G-B1", hari(2), G.id, "10", "5100");
  const g = await batal("G-J1", hari(3));
  cek("G: nilai pada biaya asal", g.restoredValue.toFixed(2), "25000.00");
  cek("G: selisih HPP (HPP turun)", g.adjustment.toFixed(2), "-500.00");
  cek(
    "G: jurnal selisih",
    await jurnal("UJI4_VOID_SELISIH", "G-J1"),
    "UJI4-HPP D0.00 K500.00 | UJI4-PERS D500.00 K0.00",
  );
  cek("G: stok", await saldo(G.id), "10.0000");
  cek("G: lapisan", await sisa(G.id), "5,5");
  const lg = await prisma.stockLayer.findMany({ where: { itemId: G.id }, orderBy: { id: "asc" } });
  cek("G: lapisan kembali berbiaya nyata", lg[1].unitCost.toFixed(6), "5100.000000");
  await konsisten("G", G.id);

  // ---- 6. retur jual sebagian-sebagian
  const R = await mk("UJI4-R", "0");
  await masuk("R-1", hari(1), R.id, "10", "1000");
  await masuk("R-2", hari(2), R.id, "10", "1200");
  await keluar("R-J1", hari(3), R.id, "15");
  const r1 = await retur("R-RT1", hari(4), R.id, "12", "R-J1");
  cek("R: nilai retur 12 (10@1000 + 2@1200)", r1.provisionalValue.toFixed(2), "12400.00");
  cek("R: stok", await saldo(R.id), "17.0000");
  await konsisten("R", R.id);
  await tolak("R: retur melebihi sisa", () => retur("R-RT2", hari(5), R.id, "4", "R-J1"), "melebihi");
  const r3 = await retur("R-RT3", hari(5), R.id, "3", "R-J1");
  cek("R: retur sisa 3 @1200", r3.provisionalValue.toFixed(2), "3600.00");
  cek("R: stok kembali penuh", await saldo(R.id), "20.0000");
  await tolak("R: retur setelah semuanya kembali", () => retur("R-RT4", hari(6), R.id, "1", "R-J1"), "melebihi");
  await tolak("R: void penjualan yang sudah diretur", () => batal("R-J1", hari(7)), "sudah memiliki retur");
  await tolak(
    "R: void dokumen retur",
    () => prisma.$transaction((tx) => voidStock(tx, { branch: cab, refType: "UJI4R", refNo: "R-RT1", date: hari(7) })),
    "retur",
  );
  await konsisten("R", R.id);
  const ulang = await retur("R-RT1", hari(4), R.id, "12", "R-J1");
  cek("R: posting ulang retur", `${ulang.alreadyPosted}/${await saldo(R.id)}`, "true/20.0000");

  // ---- 7. retur saat stok minus: barang yang kembali menutup kekurangan
  const M = await mk("UJI4-M", "500");
  await masuk("M-1", hari(1), M.id, "3", "1000");
  await keluar("M-J1", hari(2), M.id, "3");
  await keluar("M-J2", hari(3), M.id, "2");
  cek("M: stok minus", await saldo(M.id), "-2.0000");
  await retur("M-RT1", hari(4), M.id, "3", "M-J1");
  cek("M: stok", await saldo(M.id), "1.0000");
  cek("M: sisa lapisan", await sisa(M.id), "0,1");
  cek(
    "M: jurnal selisih penutupan",
    await jurnal("UJI4R_SELISIH", "M-RT1"),
    "UJI4-HPP D1000.00 K0.00 | UJI4-PERS D0.00 K1000.00",
  );
  await konsisten("M", M.id);

  // ---- 8. jurnal gagal saat void: seluruh void batal
  const N = await mk("UJI4-N", "5000");
  await keluar("N-J1", hari(1), N.id, "5");
  await masuk("N-B1", hari(2), N.id, "10", "5100");
  await prisma.item.update({ where: { id: N.id }, data: { cogsAccountId: grup.id } });
  await tolak("N: jurnal gagal membatalkan void", () => batal("N-J1", hari(3)), "akun induk");
  cek("N: stok tetap", await saldo(N.id), "5.0000");
  cek(
    "N: tidak ada movement void",
    await prisma.stockMovement.count({ where: { refType: "UJI4_VOID", itemId: N.id } }),
    0,
  );
  cek(
    "N: tidak ditandai void",
    (await prisma.stockPosting.findUniqueOrThrow({ where: { refType_refNo: { refType: "UJI4", refNo: "N-J1" } } }))
      .voidedAt,
    null,
  );
  await konsisten("N", N.id);

  // ---- 9. penolakan lain
  await tolak("dokumen belum diposting", () => batal("TIDAK-ADA", hari(8)), "belum diposting");
  const S = await mk("UJI4-S", "0");
  await tolak(
    "retur item yang tidak ada di dokumen asal",
    () => retur("S-RT1", hari(8), S.id, "1", "A-J1"),
    "tidak memiliki pengeluaran",
  );

  // ---- 10. dua retur serentak untuk jumlah yang sama
  const T = await mk("UJI4-T", "0");
  await masuk("T-1", hari(1), T.id, "10", "100");
  await keluar("T-J1", hari(2), T.id, "10");
  const hasil = await Promise.allSettled([
    retur("T-RT1", hari(3), T.id, "6", "T-J1"),
    retur("T-RT2", hari(3), T.id, "6", "T-J1"),
  ]);
  cek("T: retur serentak yang berhasil", hasil.filter((h) => h.status === "fulfilled").length, 1);
  cek("T: stok", await saldo(T.id), "6.0000");
  await konsisten("T", T.id);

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
