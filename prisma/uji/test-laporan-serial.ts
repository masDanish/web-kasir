// Uji laporan nomor seri, history nomor seri, dan mutasi stok (Modul 11), dihitung manual dan dicocokkan dengan buku besar.
// Cabang uji UJILN, dihapus otomatis.   npx tsx prisma/uji/test-laporan-serial.ts
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { Prisma } from "../../src/generated/prisma/client";
import { localDate, startOfLocalDay } from "../../src/lib/core/dates";
import { prisma } from "../../src/lib/core/prisma";
import { parseSale, postSale } from "../../src/lib/pos/pos-sale";
import { voidSale } from "../../src/lib/pos/pos-void";
import { openShift } from "../../src/lib/pos/shift";
import { addDays } from "../../src/lib/stock/stock-card";
import { parseStockDraft, postItemIn, saveStockDraft, type FormType } from "../../src/lib/stock/stock-doc";
import { totalMutation } from "../../src/lib/stock/stock-report";
import { postTransfer, receiveTransfer } from "../../src/lib/stock/stock-send";
import { konteks, lapor, stokTidakCocok } from "./periksa-laporan";
import { barangBerseri, bersihkan, cek, hitung, siapkan, tx } from "./uji-stok-data";

const P = "UJILN";
const TZ = "Asia/Jakarta";

async function main() {
  const { A, B, barang } = await siapkan(P);
  const [a] = barang;
  const sn = await barangBerseri(P);
  await tx((t) =>
    openShift(t, { branchId: A.ctx.branch.id, userId: A.ctx.userId, openingCash: new Prisma.Decimal(0) }),
  );
  const ini = localDate(new Date(), TZ);
  const h = (n: number) => addDays(ini, -n)!;
  type Baris = { itemUnitId: number; qty: string; cost?: string; serials?: string[] };
  const simpan = (
    c: typeof A,
    type: FormType,
    warehouseId: number,
    date: string,
    lines: Baris[],
    toWarehouseId?: number,
  ) =>
    tx((t) =>
      saveStockDraft(t, c.ctx, type, {
        id: null,
        clientKey: randomUUID(),
        input: parseStockDraft(
          { warehouseId, toWarehouseId, date, note: "uji", lines: lines.map((l) => ({ cost: "0", ...l })) },
          type,
        ),
      }),
    );
  const jual = async (itemUnitId: number, qty: string, harga: number, serials: string[] = []) => {
    const total = String(harga * Number(qty));
    return tx((t) =>
      postSale(
        t,
        { branch: A.ctx.branch, userId: A.ctx.userId, canDiscount: false },
        parseSale({
          clientKey: randomUUID(),
          warehouseId: A.gudang[0],
          expectedTotal: total,
          payments: [{ method: "CASH", amount: total }],
          lines: [{ itemUnitId, qty, serials }],
        }),
      ),
    );
  };
  const laporan = async (slug: string, dari: string, sampai: string, values: Record<string, string>, c: (typeof A)[]) =>
    lapor("persediaan", slug, {
      ...(await konteks(
        c.map((x) => x.ctx.branch.id),
        dari,
        sampai,
      )),
      values,
    });
  const isi = async (
    slug: string,
    dari: string,
    sampai: string,
    kolom: string[],
    values: Record<string, string> = {},
    c: (typeof A)[] = [A],
  ) =>
    (await laporan(slug, dari, sampai, values, c)).baris
      .map((x) => kolom.map((k) => (/^-?[0-9.]+$/.test(x[k] ?? "") ? Number(x[k]) : (x[k] ?? "-"))).join("/"))
      .join(", ");

  console.log("\n== Nomor seri ==");
  const m1 = await simpan(A, "ITEM_IN", A.gudang[0], h(3), [
    { itemUnitId: sn.pcs, qty: "3", cost: "60000", serials: ["S1", "S2", "S3"] },
  ]);
  await tx((t) => postItemIn(t, A.ctx, m1.id));
  await jual(sn.pcs, "1", 100000, ["S1"]);
  const n2 = await jual(sn.pcs, "1", 100000, ["S2"]);
  await tx((t) => voidSale(t, A.ctx, { id: n2.documentId, reason: "batal" }));
  const kirim = await simpan(
    A,
    "TRANSFER",
    A.gudang[0],
    ini,
    [{ itemUnitId: sn.pcs, qty: "1", serials: ["S3"] }],
    B.gudang[0],
  );
  await tx((t) => postTransfer(t, A.ctx, kirim.id));
  const S = ["Nomor seri", "Keadaan", "Gudang terakhir", "Transaksi terakhir"];
  cek(
    "kemarin: ketiganya masih di Gudang 1",
    await isi("serial", h(1), h(1), S),
    "S1/Di stok/Gudang 1/Item masuk, S2/Di stok/Gudang 1/Item masuk, S3/Di stok/Gudang 1/Item masuk",
  );
  cek("empat hari lalu: belum ada", await isi("serial", h(4), h(4), S), "");
  cek(
    "hari ini: terjual, batal jual, dan di jalan",
    await isi("serial", ini, ini, S),
    "S1/Terjual/Gudang 1/Penjualan kasir, S2/Di stok/Gudang 1/Batal penjualan kasir, S3/Dalam perjalanan/Barang dalam perjalanan/Transfer gudang",
  );
  cek("cabang tujuan belum melihatnya", await isi("serial", ini, ini, S, {}, [B]), "");
  await tx((t) => receiveTransfer(t, B.ctx, kirim.id));
  cek(
    "setelah diterima: tercatat di cabang B",
    await isi("serial", ini, ini, S, {}, [B]),
    "S3/Di stok/Gudang 3/Terima transfer antar cabang",
  );
  cek("di cabang A tinggal dua", (await laporan("serial", ini, ini, {}, [A])).n, 2);
  cek("kedua cabang: tiga nomor", (await laporan("serial", ini, ini, {}, [A, B])).n, 3);
  cek("saringan keadaan terjual", await isi("serial", ini, ini, ["Nomor seri"], { keadaan: "SOLD" }), "S1");

  const H = ["Nomor seri", "Transaksi", "Keadaan sesudahnya", "Gudang"];
  cek(
    "history S2",
    await isi("serial-riwayat", h(5), ini, H, { seri: "S2" }),
    "S2/Item masuk/Di stok/Gudang 1, S2/Penjualan kasir/Terjual/Gudang 1, S2/Batal penjualan kasir/Di stok/Gudang 1",
  );
  cek(
    "history S3 dilihat pengirim",
    await isi("serial-riwayat", ini, ini, H, { seri: "S3" }),
    "S3/Transfer gudang/Dalam perjalanan/Barang dalam perjalanan, S3/Terima transfer antar cabang/Di stok/Gudang 3 (Cabang B)",
  );
  cek(
    "history S3 dilihat penerima",
    await isi("serial-riwayat", ini, ini, H, { seri: "S3" }, [B]),
    "S3/Terima transfer antar cabang/Di stok/Gudang 3",
  );
  cek("kedua cabang: penerimaan tidak ganda", (await laporan("serial-riwayat", ini, ini, { seri: "S3" }, [A, B])).n, 2);
  // pukul 23.30 waktu cabang tetap milik hari itu
  const larut = new Date(startOfLocalDay(ini, TZ)!.getTime() - 30 * 60_000);
  const masukS1 = await prisma.serialHistory.findFirstOrThrow({
    where: { refNo: m1.number, serial: { serialNo: "S1" } },
  });
  await prisma.serialHistory.update({ where: { id: masukS1.id }, data: { date: larut } });
  cek("23.30 kemarin", await isi("serial-riwayat", h(1), h(1), ["Nomor seri", "Waktu"]), `S1/${h(1)} 23:30`);

  console.log("\n== Mutasi stok ==");
  const M = [
    "Kode barang",
    "Awal",
    "Masuk",
    "Keluar",
    "Akhir",
    "Nilai awal",
    "Nilai masuk",
    "Nilai keluar",
    "Nilai akhir",
  ];
  cek(
    "barang berseri hari ini: awal 3, masuk 1 (batal jual), keluar 3, transit sudah kosong",
    await isi("mutasi-stok", ini, ini, M, { barang: sn.code }),
    // transfer: keluar Gudang 1, masuk transit, keluar transit
    `${sn.code}/3/2/4/1/180000/120000/240000/60000`,
  );
  cek(
    "barang berseri di cabang B",
    await isi("mutasi-stok", ini, ini, M, { barang: sn.code }, [B]),
    `${sn.code}/0/1/0/1/0/60000/0/60000`,
  );
  // stok minus: jual 5 dengan harga pokok master 1.000, lalu masuk 10 @ 1.200. HPP naik 5 x 200 = 1.000
  await prisma.item.update({ where: { id: a.id }, data: { costPrice: "1000" } });
  const minus = await jual(a.pcs, "5", 5000);
  const m2 = await simpan(A, "ITEM_IN", A.gudang[0], ini, [{ itemUnitId: a.pcs, qty: "10", cost: "1200" }]);
  await tx((t) => postItemIn(t, A.ctx, m2.id));
  const PENYESUAIAN = "Penyesuaian HPP stok minus";
  const sesuai = async () =>
    (await laporan("mutasi-stok", ini, ini, {}, [A])).baris
      .filter((r) => r["Nama barang"] === PENYESUAIAN)
      .map((r) => ["Nilai masuk", "Nilai keluar", "Nilai akhir"].map((k) => Number(r[k])).join("/"))
      .join();
  cek(
    "barang A: 0 + 10 - 5, nilai 12.000 - 5.000",
    await isi("mutasi-stok", ini, ini, M, { barang: a.code }),
    `${a.code}/0/10/5/5/0/12000/5000/7000`,
  );
  cek("penyesuaian HPP 1.000, jadi nilai stok 5 x 1.200", await sesuai(), "0/1000/-1000");
  await tx((t) => voidSale(t, A.ctx, { id: minus.documentId, reason: "batal" }));
  cek(
    "setelah dibatalkan: 10 pcs senilai 13.000",
    await isi("mutasi-stok", ini, ini, M, { barang: a.code }),
    `${a.code}/0/15/5/10/0/18000/5000/13000`,
  );
  cek("penyesuaian tetap 1.000, jadi 10 x 1.200", await sesuai(), "0/1000/-1000");

  for (const [nama, c] of [
    ["cabang A", [A]],
    ["semua cabang", [A, B]],
  ] as const)
    for (const [dari, sampai] of [
      [ini, ini],
      [h(3), h(1)],
    ])
      cek(
        `${nama} ${dari} sampai ${sampai}: laporan = akun persediaan dan jumlah serial`,
        (
          await stokTidakCocok(
            await konteks(
              c.map((x) => x.ctx.branch.id),
              dari,
              sampai,
            ),
          )
        ).join("; "),
        "",
      );
  const { baris } = await laporan("mutasi-stok", ini, ini, {}, [A]);
  const lama = await totalMutation(
    prisma,
    { branchId: A.ctx.branch.id, warehouseId: null, categoryId: null, q: "" },
    { from: startOfLocalDay(ini, TZ)!, toExclusive: startOfLocalDay(addDays(ini, 1)!, TZ)! },
  );
  const barangSaja = baris.filter((r) => r["Nama barang"] !== PENYESUAIAN);
  cek(
    "sama dengan halaman Mutasi Stok",
    [
      barangSaja.length,
      ...["Nilai awal", "Nilai masuk", "Nilai keluar"].map((k) => barangSaja.reduce((x, r) => x + Number(r[k]), 0)),
    ].join("/"),
    [lama.n, Number(lama.openValue), Number(lama.inValue), Number(lama.outValue)].join("/"),
  );
}

main()
  .catch((e) => {
    hitung.gagal++;
    console.error(e);
  })
  .finally(async () => {
    await bersihkan(P).catch((e) => {
      hitung.gagal++;
      console.error(e);
    });
    console.log(hitung.gagal ? `${hitung.gagal} GAGAL` : "SEMUA LULUS");
    process.exitCode = hitung.gagal ? 1 : 0;
    await prisma.$disconnect();
  });
