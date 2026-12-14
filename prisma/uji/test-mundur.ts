// Uji transaksi stok bertanggal mundur (Modul 4 Tugas 11). Data uji berawalan "UJIM" dan dihapus otomatis.
//   npx tsx prisma/uji/test-mundur.ts [banyak putaran acak] [benih]
// Uji acak: transaksi yang sama disimpan menurut tanggal dan menurut urutan acak harus berakhir sama persis.
import "dotenv/config";
import { Prisma } from "../../src/generated/prisma/client";
import { postJournal, reverseJournal } from "../../src/lib/accounting/journal";
import { prisma } from "../../src/lib/core/prisma";
import { postStockIn, postStockOut, StockError, verifyBalances, verifyLayers } from "../../src/lib/stock/stock";
import { postStockReturn, voidStock } from "../../src/lib/stock/stock-return";
import { postStockTransfer } from "../../src/lib/stock/stock-transfer";

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;
let gagal = 0;
function cek(nama: string, hasil: unknown, harapan: unknown) {
  const ok = String(hasil) === String(harapan);
  if (!ok) gagal++;
  console.log(`${ok ? "OK   " : "GAGAL"} ${nama}: ${hasil}${ok ? "" : ` (seharusnya ${harapan})`}`);
}
async function tolak(nama: string, fn: () => Promise<unknown>, potongan: string) {
  const pesan = await fn().then(
    () => "tidak ditolak",
    (e) => (e instanceof StockError ? e.message : `BUKAN StockError: ${e}`),
  );
  const ok = pesan.includes(potongan);
  if (!ok) gagal++;
  console.log(`${ok ? "OK   " : "GAGAL"} ${nama}: ${pesan}`);
}

async function bersihkan() {
  const item = { code: { startsWith: "UJIM" } };
  const journal = { refNo: { startsWith: "UJIM" } };
  await prisma.journalLine.deleteMany({ where: { journal } });
  await prisma.journal.deleteMany({ where: { ...journal, reversesId: { not: null } } });
  await prisma.journal.deleteMany({ where: journal });
  await prisma.stockDocumentLine.deleteMany({ where: { item } });
  await prisma.stockDocument.deleteMany({ where: { number: { startsWith: "UJIM" } } });
  await prisma.stockLayerUsage.deleteMany({ where: { movement: { item } } });
  await prisma.stockMovement.deleteMany({ where: { item } });
  await prisma.stockLayer.deleteMany({ where: { item } });
  await prisma.stockBalance.deleteMany({ where: { item } });
  await prisma.stockPosting.deleteMany({ where: { refNo: { startsWith: "UJIM" } } });
  await prisma.itemUnit.deleteMany({ where: { item } });
  await prisma.item.deleteMany({ where: item });
  await prisma.warehouse.deleteMany({ where: { code: { startsWith: "UJIM" } } });
  await prisma.unit.deleteMany({ where: { name: { startsWith: "UJIM" } } });
  await prisma.account.deleteMany({ where: { code: { startsWith: "UJIM" } } });
}

const hari = (n: number, bulan = 10) => new Date(Date.UTC(2026, bulan, n, 3));
type Tx = Prisma.TransactionClient;
const tx = <T>(fn: (t: Tx) => Promise<T>) => prisma.$transaction(fn, { timeout: 60_000, maxWait: 60_000 });

async function main() {
  await bersihkan();
  const branch = await prisma.branch.findFirstOrThrow({ where: { active: true }, orderBy: { id: "asc" } });
  const cab = { id: branch.id, code: branch.code, timezone: branch.timezone };
  const unit = await prisma.unit.create({ data: { name: "UJIM-pcs" } });
  const gd = await prisma.warehouse.create({ data: { code: "UJIM-1", name: "Gudang uji", branchId: branch.id } });
  const gd2 = await prisma.warehouse.create({ data: { code: "UJIM-2", name: "Gudang dua", branchId: branch.id } });
  type Barang = { id: number; kode: string; pers: number; hpp: number; lawan: number };
  const mk = async (kode: string, costPrice: string, useSerial = false): Promise<Barang> => {
    const akun = async (k: string, type: "ASSET" | "COGS" | "EQUITY") =>
      (await prisma.account.create({ data: { code: `UJIM-${kode}-${k}`, name: k, type } })).id;
    const [pers, hpp, lawan] = [await akun("P", "ASSET"), await akun("H", "COGS"), await akun("L", "EQUITY")];
    const it = await prisma.item.create({
      data: {
        code: `UJIM-${kode}`,
        name: kode,
        costPrice,
        useSerial,
        inventoryAccountId: pers,
        cogsAccountId: hpp,
        units: { create: { unitId: unit.id, conversion: "1" } },
      },
    });
    return { id: it.id, kode, pers, hpp, lawan };
  };
  const ref = (b: Barang, no: string, date: Date, refType: string) => ({
    branch: cab,
    refType,
    refNo: `UJIM-${b.kode}-${no}`,
    date,
  });
  const masuk = (b: Barang, no: string, date: Date, qty: string, unitCost: string, refType = "UJIM") =>
    tx(async (t) => {
      const r = ref(b, no, date, refType);
      const x = await postStockIn(t, { ...r, lines: [{ itemId: b.id, warehouseId: gd.id, qty, unitCost }] });
      const lines = [
        { accountId: b.pers, debit: x.totalValue },
        { accountId: b.lawan, credit: x.totalValue },
      ];
      await postJournal(t, { ...r, lines });
      return x;
    });
  const keluar = (b: Barang, no: string, date: Date, qty: string, refType = "UJIM") =>
    tx(async (t) => {
      const r = ref(b, no, date, refType);
      const x = await postStockOut(t, { ...r, lines: [{ itemId: b.id, warehouseId: gd.id, qty }] });
      const lines = [
        { accountId: b.hpp, debit: x.totalCost },
        { accountId: b.pers, credit: x.totalCost },
      ];
      await postJournal(t, { ...r, lines });
      return x;
    });
  const saldoAkun = async (accountId: number, sampai?: Date) => {
    const s = await prisma.journalLine.aggregate({
      _sum: { debit: true, credit: true },
      where: { accountId, ...(sampai && { journal: { date: { lt: sampai } } }) },
    });
    return new D(s._sum.debit ?? 0).sub(s._sum.credit ?? 0);
  };
  const lapisan = async (b: Barang) =>
    (await prisma.stockLayer.findMany({ where: { itemId: b.id }, orderBy: [{ date: "asc" }, { id: "asc" }] }))
      .map((l) => `${l.qtyRemaining}@${l.unitCost}`)
      .join(" ");
  /** Biaya nyata satu pengeluaran: lapisan, ditambah penutup kekurangan, ditambah yang belum tertutup. */
  const biaya = async (b: Barang, no: string) => {
    const u = await prisma.stockLayerUsage.findMany({ where: { movement: { refNo: `UJIM-${b.kode}-${no}` } } });
    const nol = new D(0);
    return u
      .reduce(
        (s: Dec, x) =>
          s.add(
            x.layerId !== null ? x.qty.mul(x.unitCost) : x.coveredCost.add(x.qty.sub(x.coveredQty).mul(x.unitCost)),
          ),
        nol,
      )
      .toFixed(2);
  };
  /** Saldo, lapisan, dan akun persediaan harus cocok. */
  const sehat = async (b: Barang): Promise<string> => {
    const layers = await prisma.stockLayer.findMany({ where: { itemId: b.id } });
    const usages = await prisma.stockLayerUsage.findMany({ where: { layerId: null, movement: { itemId: b.id } } });
    const nilai = layers
      .reduce((s: Dec, l) => s.add(l.qtyRemaining.mul(l.unitCost)), new D(0))
      .sub(usages.reduce((s: Dec, u) => s.add(u.qty.sub(u.coveredQty).mul(u.unitCost)), new D(0)));
    const akun = await saldoAkun(b.pers);
    const beda = [
      ...(await verifyBalances(prisma, [b.id])).map(() => "saldo"),
      ...(await verifyLayers(prisma, [b.id])).map(() => "lapisan"),
      ...(nilai.sub(akun).abs().gt("0.05") ? [`nilai ${nilai} akun ${akun}`] : []),
    ];
    return beda.join(", ") || "cocok";
  };

  console.log("-- 1. faktur beli terlambat diinput, barangnya sudah terjual minus");
  const A = await mk("A", "5000");
  await keluar(A, "J1", hari(10), "4");
  await masuk(A, "B1", hari(5), "10", "4000");
  cek("HPP nyata 4 x 4.000", await biaya(A, "J1"), "16000.00");
  cek("akun HPP", await saldoAkun(A.hpp), 16000);
  cek("sisa 6 @4.000", await lapisan(A), "6@4000");
  cek("konsisten", await sehat(A), "cocok");
  const jA = await prisma.journal.findFirstOrThrow({ where: { refType: "UJIM_SELISIH", refNo: "UJIM-A-B1" } });
  cek("selisih dijurnal di tanggal penjualan", jA.date.toISOString(), hari(10).toISOString());
  const gA = await prisma.stockMovement.findFirstOrThrow({ where: { refNo: "UJIM-A-J1" } });
  cek("nilai gerakan lama tidak diubah", gA.value, -20000);

  console.log("-- 2. barang masuk lebih tua menggeser FIFO dua penjualan");
  const B = await mk("B", "0");
  await masuk(B, "B1", hari(8), "10", "1000");
  await masuk(B, "B2", hari(12), "10", "1200");
  await keluar(B, "J1", hari(9), "6"); // semula 6 x 1.000
  await keluar(B, "J2", hari(13), "8"); // semula 4 x 1.000 + 4 x 1.200
  await masuk(B, "B0", hari(2), "5", "700");
  // J1: 5 x 700 + 1 x 1.000 = 4.500; J2: 8 x 1.000 = 8.000
  cek("HPP J1 dan J2", `${await biaya(B, "J1")} ${await biaya(B, "J2")}`, "4500.00 8000.00");
  cek("sisa", await lapisan(B), "0@700 1@1000 10@1200");
  cek("akun HPP", await saldoAkun(B.hpp), 12500);
  cek("konsisten", await sehat(B), "cocok");
  console.log("-- 3. penjualan bertanggal mundur, lalu sekali lagi");
  await keluar(B, "J0", hari(8), "2");
  // lapisan 5@700 10@1000 10@1200: J0 = 1.400; J1 = 2.100 + 3.000 = 5.100; J2 = 7 x 1.000 + 1 x 1.200 = 8.200
  cek(
    "HPP J0, J1, J2",
    `${await biaya(B, "J0")} ${await biaya(B, "J1")} ${await biaya(B, "J2")}`,
    "1400.00 5100.00 8200.00",
  );
  cek("sisa", await lapisan(B), "0@700 0@1000 9@1200");
  cek("akun HPP", await saldoAkun(B.hpp), 14700);
  cek("konsisten", await sehat(B), "cocok");

  console.log("-- 4. pembatalan dan retur sesudah hitung ulang");
  const voidKeluar = (b: Barang, no: string, date: Date) =>
    tx(async (t) => {
      const r = ref(b, no, date, "UJIM");
      await voidStock(t, r);
      await reverseJournal(t, r);
    });
  await voidKeluar(B, "J2", hari(20));
  cek("batal penjualan: HPP tinggal J0 + J1", await saldoAkun(B.hpp), 6500);
  cek("konsisten", await sehat(B), "cocok");
  await tx(async (t) => {
    const r = ref(B, "R1", hari(21), "UJIMR");
    const x = await postStockReturn(t, {
      ...r,
      lines: [{ itemId: B.id, warehouseId: gd.id, qty: "6", sourceRefType: "UJIM", sourceRefNo: "UJIM-B-J1" }],
    });
    const lines = [
      { accountId: B.pers, debit: x.provisionalValue },
      { accountId: B.hpp, credit: x.provisionalValue },
    ];
    await postJournal(t, { ...r, lines });
  });
  cek("retur J1 seluruhnya: HPP tinggal J0", await saldoAkun(B.hpp), 1400);
  cek("konsisten", await sehat(B), "cocok");
  await tolak("ada pembatalan sesudahnya", () => masuk(B, "B9", hari(3), "1", "1"), "pembatalan");
  await tolak("pembelian mundur yang barangnya terpakai", () => voidKeluar(B, "B0", hari(22)), "sudah terpakai");

  console.log("-- 5. selisih dijurnal di bulan penjualannya");
  const C = await mk("C", "0");
  await masuk(C, "B1", hari(1), "10", "1000");
  await keluar(C, "J1", hari(10), "5");
  await keluar(C, "J2", hari(5, 11), "5");
  await masuk(C, "B0", hari(20, 9), "7", "400");
  // Nov: 5 x 400 = 2.000; Des: 2 x 400 + 3 x 1.000 = 3.800
  cek("HPP November", await saldoAkun(C.hpp, hari(1, 11)), 2000);
  cek("HPP sampai Desember", await saldoAkun(C.hpp), 5800);
  cek(
    "dua jurnal",
    await prisma.journal.count({ where: { refType: "UJIM_SELISIH", refNo: { startsWith: "UJIM-C-B0" } } }),
    2,
  );

  console.log("-- 6. penolakan, tanpa sisa apa pun");
  const E = await mk("E", "0");
  await masuk(E, "B1", hari(5), "10", "1000");
  await keluar(E, "J1", hari(10), "8", "ITEM_OUT");
  const isi = async () =>
    `${await lapisan(E)} ${await prisma.stockMovement.count({ where: { itemId: E.id } })} ${await saldoAkun(E.hpp)}`;
  const semula = await isi();
  await tolak("stok tanggal itu kurang (item keluar)", () => keluar(E, "K0", hari(2), "1", "ITEM_OUT"), "tidak cukup");
  await tolak(
    "item keluar sesudahnya menjadi minus",
    () => keluar(E, "J0", hari(6), "5"),
    "tidak cukup untuk UJIM-E-J1",
  );
  cek("tidak ada yang berubah", await isi(), semula);
  await tx((t) =>
    postStockTransfer(t, {
      ...ref(E, "T1", hari(12), "UJIMT"),
      lines: [{ itemId: E.id, fromWarehouseId: gd.id, toWarehouseId: gd2.id, qty: "1" }],
    }),
  );
  await tolak("ada transfer sesudahnya", () => masuk(E, "B0", hari(3), "1", "1"), "transfer");
  const F = await mk("F", "0");
  await masuk(F, "B1", hari(5), "10", "1000");
  await prisma.stockDocument.create({
    data: {
      number: "UJIM-OP",
      type: "OPNAME",
      status: "POSTED",
      date: hari(10),
      branchId: branch.id,
      toWarehouseId: gd.id,
      lines: {
        create: {
          itemId: F.id,
          itemUnitId: (await prisma.itemUnit.findFirstOrThrow({ where: { itemId: F.id } })).id,
          qty: "0",
          conversion: "1",
        },
      },
    },
  });
  await tolak("barang sudah diopname sesudahnya", () => masuk(F, "B0", hari(3), "1", "1"), "opname");
  cek("sesudah opname tetap boleh", (await masuk(F, "B2", hari(11), "1", "1")).alreadyPosted, false);

  const putaran = Number(process.argv[2] ?? 12);
  let benih = Number(process.argv[3] ?? 20261215);
  console.log(`-- 7. ${putaran} putaran acak, benih ${benih}`);
  const acak = () => {
    benih = (benih * 1103515245 + 12345) % 2147483648;
    return benih / 2147483648;
  };
  const bulat = (a: number, b: number) => a + Math.floor(acak() * (b - a + 1));
  let berubah = 0;
  for (let p = 1; p <= putaran; p++) {
    const langkah = Array.from({ length: bulat(6, 18) }, (_, i) => ({
      no: `${i}`,
      masuk: acak() < 0.5,
      // beberapa transaksi pada hari yang sama, dibedakan menitnya
      date: new Date(hari(bulat(1, 25)).getTime() + i * 60_000),
      qty: String(bulat(1, 12)),
      harga: String(bulat(5, 30) * 100),
    }));
    const urut = [...langkah].sort((a, b) => a.date.getTime() - b.date.getTime());
    const campur = [...langkah];
    for (let i = campur.length - 1; i > 0; i--) {
      const j = bulat(0, i);
      [campur[i], campur[j]] = [campur[j], campur[i]];
    }
    const hasil: string[] = [];
    for (const [k, daftar] of [urut, campur].entries()) {
      const b = await mk(`Z${p}${"UC"[k]}`, "900");
      for (const s of daftar) {
        if (s.masuk) await masuk(b, s.no, s.date, s.qty, s.harga);
        else await keluar(b, s.no, s.date, s.qty);
        const h = await sehat(b);
        if (h !== "cocok") cek(`putaran ${p} sesudah ${s.no}`, h, "cocok");
      }
      // kekurangan yang belum tertutup memakai biaya sementara yang boleh berbeda; sesudah barangnya masuk harus sama persis
      await masuk(b, "TUTUP", hari(27), "300", "1111");
      const biayaJual: string[] = [];
      for (const s of urut) if (!s.masuk) biayaJual.push(`${s.no}:${await biaya(b, s.no)}`);
      hasil.push(`HPP ${await saldoAkun(b.hpp)} | ${await lapisan(b)} | ${biayaJual.join(" ")}`);
      if (k === 1)
        berubah += await prisma.journal.count({
          where: { refType: "UJIM_SELISIH", refNo: { startsWith: `UJIM-${b.kode}-` } },
        });
    }
    if (hasil[0] !== hasil[1]) cek(`putaran ${p}`, hasil[1], hasil[0]);
  }
  cek("urutan acak = urutan tanggal, dan hitung ulang memang terjadi", berubah > putaran, true);

  await bersihkan();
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
