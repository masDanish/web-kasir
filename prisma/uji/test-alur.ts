// Uji alur lengkap dua cabang (Modul 13): input item, beli, jual, bayar, persediaan, kas, lalu laporan.
// Semua angka dihitung tangan dari isi alur-data.ts. Berjalan di database sementara.   npx tsx prisma/uji/test-alur.ts
import { buang, pasang } from "./db-sementara";

const DB = "web_kasir_uji_alur";
let gagal = 0;
const cek = (nama: string, hasil: unknown, harapan: unknown) => {
  const ok = String(hasil) === String(harapan);
  if (!ok) gagal++;
  console.log(`${ok ? "OK   " : "GAGAL"} ${nama}: ${hasil || "-"}${ok ? "" : ` (seharusnya ${harapan})`}`);
};

async function main() {
  process.env.DATABASE_URL = await pasang(DB, ["prisma/seed.ts", "prisma/data-contoh.ts"]);
  const { prisma } = await import("../../src/lib/core/prisma");
  const { isiAlur } = await import("./alur-data");
  const L = await import("./periksa-laporan");
  const { verifyBalances, verifyLayers } = await import("../../src/lib/stock/stock");
  const { verifySerials } = await import("../../src/lib/stock/serial");
  const { pointBalance } = await import("../../src/lib/points/points");
  const { voidInvoice } = await import("../../src/lib/purchase/purchase-invoice");
  const { voidSalesInvoice } = await import("../../src/lib/sales/sales-invoice");
  const { voidStockDoc } = await import("../../src/lib/stock/stock-doc");
  try {
    const a = await isiAlur();
    const [idA, idB] = [a.A.branch.id, a.B.branch.id];
    const ctx = (ids: number[]) => L.konteks(ids, `${a.tanggal.slice(0, 8)}01`, a.tanggal);
    const saldo = async (branchId: number, code: string) => {
      const r = await prisma.journalLine.aggregate({
        _sum: { debit: true, credit: true },
        where: { account: { code }, journal: { branchId } },
      });
      return Number(r._sum.debit ?? 0) - Number(r._sum.credit ?? 0);
    };

    console.log("-- stok dan saldo akun");
    const stok = async (warehouseId: number) =>
      (
        await prisma.stockBalance.findUniqueOrThrow({
          where: { itemId_warehouseId: { itemId: a.item, warehouseId } },
        })
      ).qty;
    cek("stok Payung di cabang utama", await stok(a.gudang.A), 20);
    cek("stok Payung di cabang kedua", await stok(a.gudang.B), 3);
    const daftar = async (id: number, kode: string[]) =>
      (await Promise.all(kode.map(async (k) => `${k}=${await saldo(id, k)}`))).join(" ");
    // kas 5.000.000 - DP 100.000 - 60.000 - 100.000 + DP jual 50.000 + 60.000 - 25.000 + 50.000 - 1.000.000 - 100.000
    cek(
      "akun cabang utama",
      await daftar(idA, ["1100", "1101", "1102", "1105", "1107", "1301", "1302", "2102", "2103"]),
      "1100=3775000 1101=50000 1102=1000000 1105=0 1107=340000 1301=5856000 1302=60000 2102=-785000 2103=0",
    );
    cek(
      "akun cabang kedua",
      await daftar(idB, ["1100", "1101", "1102", "1107", "1301", "1302", "2102"]),
      "1100=2000000 1101=40000 1102=30000 1107=0 1301=44000 1302=-60000 2102=-26000",
    );
    cek(
      "saldo poin Ibu Sari",
      await pointBalance(prisma, (await prisma.customer.findUniqueOrThrow({ where: { code: "CTHP2" } })).id),
      13,
    );

    console.log("-- laporan");
    const baris = async (slug: string, ids: number[], nama: string[]) => {
      const r = await L.lapor("akuntansi", slug, await ctx(ids));
      return nama.map((n) => Number(r.baris.find((b) => b.Perkiraan === n)?.Jumlah ?? NaN)).join(" ");
    };
    const LABA = ["Laba (rugi) kotor", "Laba (rugi) bersih"];
    // kas masuk 50.000 ke 4201 Pendapatan Lain-lain: kelompok Pendapatan Lain, jadi di luar laba kotor
    cek("laba rugi cabang utama", await baris("laba-rugi", [idA], LABA), "85000 4200");
    cek("laba rugi cabang kedua", await baris("laba-rugi", [idB], LABA), "28000 28000");
    cek("laba rugi dua cabang", await baris("laba-rugi", [idA, idB], LABA), "113000 32200");
    for (const [nama, ids, aset] of [
      ["cabang utama", [idA], 11_081_000],
      ["cabang kedua", [idB], 2_054_000],
      ["dua cabang", [idA, idB], 13_135_000],
    ] as const) {
      const r = await L.lapor("akuntansi", "neraca", await ctx([...ids]));
      const pasiva = r.baris.find((b) => b.Perkiraan === "Jumlah kewajiban dan modal")?.Jumlah;
      const asetBaris = r.baris.find((b) => b.Perkiraan === "Jumlah aktiva")?.Jumlah;
      const selisih = r.baris.some((b) => b.Perkiraan?.startsWith("Selisih"));
      cek(`neraca ${nama}`, `${Number(asetBaris)} ${Number(pasiva)} ${selisih}`, `${aset} ${aset} false`);
    }
    const item = (await L.lapor("penjualan", "per-item", await ctx([idA, idB]))).total;
    cek(
      "penjualan per item dua cabang",
      `${item.Penjualan} ${item.Retur} ${item.HPP} ${item["Laba kotor"]}`,
      "320000 50000 162000 108000",
    );
    for (const [nama, ids] of [
      ["cabang utama", [idA]],
      ["cabang kedua", [idB]],
      ["dua cabang", [idA, idB]],
    ] as const) {
      const c = await ctx([...ids]);
      for (const periksa of [
        L.laporanBeliTidakCocok,
        L.laporanJualTidakCocok,
        L.tagihanTidakCocok,
        L.persediaanTidakCocok,
        L.stokTidakCocok,
        L.kasJurnalTidakCocok,
      ])
        cek(`${periksa.name} ${nama}`, (await periksa(c)).join("; "), "");
      cek(`bukuTidakCocok ${nama}`, (await L.bukuTidakCocok(c)).join("; "), "");
    }
    cek(
      "stok, lapisan, dan nomor seri konsisten",
      (await Promise.all([verifyBalances(prisma), verifyLayers(prisma), verifySerials(prisma)])).flat().length,
      0,
    );

    console.log("-- batas cabang");
    const tolak = async (nama: string, fn: (t: Parameters<typeof voidInvoice>[0]) => Promise<unknown>) => {
      const pesan = await prisma.$transaction(fn).then(
        () => "diterima",
        (e: Error) => (/tidak ditemukan/.test(e.message) ? "ditolak" : e.message),
      );
      cek(nama, pesan, "ditolak");
    };
    await tolak("faktur beli cabang lain", (t) => voidInvoice(t, a.B, a.dokumen["pembelian/faktur"], "coba saja"));
    await tolak("faktur jual cabang lain", (t) => voidSalesInvoice(t, a.B, a.dokumen["penjualan/faktur"], "coba saja"));
    await tolak("item keluar cabang lain", (t) =>
      voidStockDoc(t, a.B, "ITEM_OUT", a.dokumen["persediaan/keluar"], "coba saja"),
    );
  } finally {
    await prisma.$disconnect();
    await buang(DB);
  }
}
main()
  .catch((e) => {
    console.error(e);
    gagal++;
  })
  .finally(() => {
    console.log(gagal ? `GAGAL: ${gagal} pemeriksaan` : "Semua lulus.");
    process.exitCode = gagal ? 1 : 0;
  });
