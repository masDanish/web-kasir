// Uji penutupan stok minus Modul 4, Tugas 5. Data uji berawalan "UJI4" dan dihapus otomatis.
//   npx tsx prisma/uji/test-tutup.ts
import "dotenv/config";
import { postStockIn, postStockOut, verifyBalances, verifyLayers } from "../../src/lib/stock/stock";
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
  const tertutup = async (refNo: string) =>
    (
      await prisma.stockLayerUsage.findFirstOrThrow({ where: { layerId: null, movement: { refType: "UJI4", refNo } } })
    ).coveredQty.toFixed(4);

  // ---- 1. biaya nyata lebih tinggi: HPP naik
  const A = await mk("UJI4-A", "1000");
  const a1 = await keluar("A-J1", hari(1), A.id, "5");
  cek("A: HPP sementara dari harga master", a1.totalCost.toFixed(2), "5000.00");
  cek("A: stok minus", await saldo(A.id), "-5.0000");
  const a2 = await masuk("A-1", hari(2), A.id, "10", "1200");
  cek("A: ditutup/selisih", `${a2.done[0].coveredQty.toFixed(4)}/${a2.totalAdjustment.toFixed(2)}`, "5.0000/1000.00");
  cek("A: nilai masuk tetap penuh", a2.totalValue.toFixed(2), "12000.00");
  cek("A: stok dan sisa lapisan", `${await saldo(A.id)} ${await sisa(A.id)}`, "5.0000 5");
  cek("A: kekurangan tercatat tertutup", await tertutup("A-J1"), "5.0000");
  cek("A: jurnal selisih", await jurnal("UJI4_SELISIH", "A-1"), "UJI4-HPP D1000.00 K0.00 | UJI4-PERS D0.00 K1000.00");
  await konsisten("A", A.id);

  // posting ulang tidak menggandakan penutupan maupun jurnal
  const ulang = await masuk("A-1", hari(2), A.id, "10", "1200");
  cek(
    "A: posting ulang",
    `${ulang.alreadyPosted} ${await saldo(A.id)} ${await tertutup("A-J1")}`,
    "true 5.0000 5.0000",
  );
  cek(
    "A: jurnal selisih tetap satu",
    await prisma.journal.count({ where: { refType: "UJI4_SELISIH", refNo: "A-1" } }),
    1,
  );

  // sisa habis terjual: total HPP (sementara + selisih + jual terakhir) = total pembelian
  const a3 = await keluar("A-J2", hari(3), A.id, "5");
  cek("A: total HPP = total pembelian", a1.totalCost.add(a2.totalAdjustment).add(a3.totalCost).toFixed(2), "12000.00");
  await konsisten("A akhir", A.id);

  // ---- 2. biaya nyata lebih rendah: HPP turun
  const B = await mk("UJI4-B", "1000");
  await keluar("B-J1", hari(1), B.id, "5");
  const b = await masuk("B-1", hari(2), B.id, "10", "900");
  cek("B: selisih negatif", b.totalAdjustment.toFixed(2), "-500.00");
  cek("B: jurnal selisih", await jurnal("UJI4_SELISIH", "B-1"), "UJI4-HPP D0.00 K500.00 | UJI4-PERS D500.00 K0.00");
  await konsisten("B", B.id);

  // ---- 3. biaya sama: tertutup tanpa jurnal
  const C = await mk("UJI4-C", "1000");
  await keluar("C-J1", hari(1), C.id, "5");
  const c = await masuk("C-1", hari(2), C.id, "5", "1000");
  cek("C: ditutup/selisih", `${c.done[0].coveredQty.toFixed(4)}/${c.totalAdjustment.toFixed(2)}`, "5.0000/0.00");
  cek("C: tanpa jurnal", await jurnal("UJI4_SELISIH", "C-1"), "tidak ada");
  await konsisten("C", C.id);

  // ---- 4. penutupan bertahap
  const E = await mk("UJI4-E", "1000");
  await keluar("E-J1", hari(1), E.id, "10");
  const e1 = await masuk("E-1", hari(2), E.id, "4", "1100");
  cek(
    "E: tahap 1",
    `${e1.done[0].coveredQty.toFixed(4)}/${e1.totalAdjustment.toFixed(2)}/${await saldo(E.id)}`,
    "4.0000/400.00/-6.0000",
  );
  await konsisten("E tahap 1", E.id);
  const e2 = await masuk("E-2", hari(3), E.id, "10", "1200");
  cek(
    "E: tahap 2",
    `${e2.done[0].coveredQty.toFixed(4)}/${e2.totalAdjustment.toFixed(2)}/${await saldo(E.id)}`,
    "6.0000/1200.00/4.0000",
  );
  cek("E: sisa lapisan", await sisa(E.id), "0,4");
  await konsisten("E tahap 2", E.id);

  // ---- 5. kekurangan tertua ditutup lebih dulu
  const F = await mk("UJI4-F", "1000");
  await keluar("F-J1", hari(1), F.id, "3");
  await keluar("F-J2", hari(2), F.id, "3");
  await masuk("F-1", hari(3), F.id, "4", "1000");
  cek("F: tertua dulu", `${await tertutup("F-J1")}/${await tertutup("F-J2")}`, "3.0000/1.0000");
  await konsisten("F", F.id);

  // ---- 6. dua barang masuk serentak tidak menutup kekurangan yang sama dua kali
  const G = await mk("UJI4-G", "1000");
  await keluar("G-J1", hari(1), G.id, "6");
  const g = await Promise.all(["G-1", "G-2"].map((no) => masuk(no, hari(2), G.id, "5", "1100")));
  cek(
    "G: total ditutup",
    g.reduce((s, x) => s + Number(x.done[0].coveredQty), 0),
    6,
  );
  cek("G: kekurangan tertutup", await tertutup("G-J1"), "6.0000");
  cek("G: stok", await saldo(G.id), "4.0000");
  await konsisten("G", G.id);

  // ---- 7. jurnal selisih gagal (akun grup): seluruh posting batal
  const H = await mk("UJI4-H", "1000");
  await keluar("H-J1", hari(1), H.id, "5");
  await prisma.item.update({ where: { id: H.id }, data: { cogsAccountId: grup.id } });
  await tolak("H: jurnal ke akun grup", () => masuk("H-1", hari(2), H.id, "10", "1200"), "UJI4-GRUP");
  cek("H: stok dan penutupan tidak berubah", `${await saldo(H.id)} ${await tertutup("H-J1")}`, "-5.0000 0.0000");
  cek("H: tidak ada lapisan", await prisma.stockLayer.count({ where: { itemId: H.id } }), 0);
  cek("H: dokumen tidak tertanda", await prisma.stockPosting.count({ where: { refType: "UJI4", refNo: "H-1" } }), 0);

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
