// Uji laporan penjualan (Modul 11): nilai dihitung manual, poin, pembatalan lintas bulan, nota pukul 23.30, dan buku besar.
//   npx tsx prisma/uji/test-laporan-jual.ts
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { Prisma } from "../../src/generated/prisma/client";
import { prisma } from "../../src/lib/core/prisma";
import { startOfLocalDay } from "../../src/lib/core/dates";
import { adjustPoints } from "../../src/lib/points/points";
import { parseSale, postSale } from "../../src/lib/pos/pos-sale";
import { voidSale } from "../../src/lib/pos/pos-void";
import { openShift } from "../../src/lib/pos/shift";
import { findReport } from "../../src/lib/report/registry";
import { parseSalesDraft } from "../../src/lib/sales/sales";
import { postSalesInvoice, saveSalesInvoice, voidSalesInvoice } from "../../src/lib/sales/sales-invoice";
import { loadSold, parseSalesReturn, postSalesReturn, quoteSalesReturn } from "../../src/lib/sales/sales-return";
import { addDays } from "../../src/lib/stock/stock-card";
import { duaBulan, konteks, laporanJualTidakCocok, lapor } from "./periksa-laporan";
import { beli, jual, siapkanKeuangan } from "./uji-keuangan-data";
import { bersihkan, cek, denganPoin, hitung, tx } from "./uji-stok-data";

const P = "UJILJ";
const tunai = (amount: string) => ({ method: "CASH" as const, bankId: null, reference: null, amount });

async function main() {
  await hapus();
  const d = await siapkanKeuangan(P);
  const { branch, userId } = d.A.ctx;
  const jctx = d.jualCtx(d.A);
  const { ini, awalIni, akhirLalu, awalLalu } = duaBulan(branch.timezone);
  const lalu = () => konteks([branch.id], awalLalu, akhirLalu);
  const kini = () => konteks([branch.id], awalIni, ini);
  const sales = (await prisma.salesperson.create({ data: { code: `${P}-N`, name: "Sales uji", commissionRate: "2" } }))
    .id;
  await beli(d, d.A, "10000", null, awalLalu); // stok awal

  // faktur bulan lalu: 10 x 5.000 diskon baris 10% = 45.000; diskon nota 10% = 40.500; pajak 11% = 4.455; biaya 1.000; dibayar 5.955
  const faktur = async (x: object, paid: string | null) =>
    tx(async (t) => {
      const input = parseSalesDraft({
        customerId: d.pelanggan,
        warehouseId: d.A.gudang[0],
        date: akhirLalu,
        otherCost: "0",
        ...x,
      });
      const f = await saveSalesInvoice(t, jctx, {
        id: null,
        clientKey: randomUUID(),
        orderId: null,
        dueDate: null,
        input,
      });
      await postSalesInvoice(t, jctx, {
        id: f.id,
        deposit: "0",
        payment: paid ? tunai(paid) : null,
        overrideCredit: false,
      });
      return f;
    });
  const f1 = await faktur(
    {
      taxMode: "EXCLUDE",
      taxRate: "11",
      discount: "10",
      otherCost: "1000",
      sales: [sales],
      lines: [{ itemUnitId: d.barang[0].pcs, qty: "10", price: "5000", discount: "10" }],
    },
    "5955",
  );
  const kolom = ["Potongan nota", "Nilai barang", "Pajak", "Biaya lain", "Total", "Dibayar", "Poin", "Piutang"];
  const ringkas = async (c: Awaited<ReturnType<typeof konteks>>, values = {}) => {
    const { n, total } = await lapor("penjualan", "penjualan", { ...c, values });
    return [n, ...kolom.map((k) => total[k])].join("/");
  };
  const harapan = "1/4500/40500/4455/1000/45955/5955/0/40000";
  cek("bulan lalu: baris/potongan/barang/pajak/biaya/total/dibayar/poin/piutang", await ringkas(await lalu()), harapan);

  // nota kasir bulan ini: 4 x 5.000 = 20.000, dibayar 50 poin x 100 = 5.000 dan tunai 15.000
  await tx((t) => openShift(t, { branchId: branch.id, userId, openingCash: new Prisma.Decimal("100000") }));
  const aturan = { active: true, earnPer: "10000", payValue: "100" };
  await denganPoin(aturan, (t) =>
    adjustPoints(t, d.A.ctx, { customerId: d.pelanggan, points: 80, note: "awal", clientKey: randomUUID() }),
  );
  const nota = (qty: string, payments: object[], total: string) =>
    denganPoin(aturan, (t) =>
      postSale(
        t,
        { branch, userId, canDiscount: false },
        parseSale({
          clientKey: randomUUID(),
          warehouseId: d.A.gudang[0],
          customerId: d.pelanggan,
          expectedTotal: total,
          payments,
          sales: [sales],
          lines: [{ itemUnitId: d.barang[0].pcs, qty }],
        }),
      ),
    );
  const n1 = await nota(
    "4",
    [
      { method: "POINT", points: 50, amount: "0" },
      { method: "CASH", amount: "20000" },
    ],
    "20000",
  );
  cek("kasir dengan poin (kembalian tidak ikut)", await ringkas(await kini()), "1/0/20000/0/0/20000/15000/5000/0");

  // QRIS lewat bank, lalu dibatalkan: baris asal dan baris minus di hari yang sama
  const n2 = await nota("1", [{ method: "QRIS", bankId: d.bank, amount: "5000" }], "5000");
  await tx((t) => voidSale(t, d.A.ctx, { id: n2.documentId, reason: "salah barang" }));
  cek("nota dibatalkan saling meniadakan", await ringkas(await kini()), "3/0/20000/0/0/20000/15000/5000/0");

  // retur 2 dari 4 barang nota yang seperempatnya dibayar poin
  const retur = async (id: number, qty: string) => {
    const sold = await loadSold(prisma, branch.id, id);
    const lines = [{ sourceLineId: sold.lines[0].id, qty }];
    const { refund } = quoteSalesReturn(sold, lines);
    return denganPoin(aturan, (t) =>
      postSalesReturn(
        t,
        jctx,
        parseSalesReturn({ clientKey: randomUUID(), invoiceId: id, lines }),
        refund.isZero() ? null : tunai(refund.toFixed(2)),
      ),
    );
  };
  await retur(n1.documentId, "2");
  // retur faktur memotong piutang: 1 dari 10 = 4.050 + pajak 445,50
  await retur(f1.id, "1");
  const r = await lapor("penjualan", "retur", await kini());
  cek(
    "retur: total/potong piutang/uang/poin",
    r.baris
      .map((b) => [b.Total, b["Potong piutang"], b["Uang kembali"], b["Kembali poin"]].map(Number).join("/"))
      .join(", "),
    "10000/0/7500/2500, 4495.5/4495.5/0/0",
  );
  cek("retur: asalnya", r.baris.map((b) => b.Dari).join(), `${n1.number},${f1.number}`);

  // faktur bulan lalu dibatalkan bulan ini
  const f2 = await faktur(
    {
      taxMode: "INCLUDE",
      taxRate: "11",
      lines: [{ itemUnitId: d.barang[1].pcs, qty: "2", price: "5550", discount: "0" }],
    },
    null,
  );
  await tx((t) => voidSalesInvoice(t, jctx, f2.id, "batal beli"));
  cek(
    "bulan lalu tetap memuat faktur yang batal",
    await ringkas(await lalu(), { macam: "SALE" }),
    "2/4500/50500/5555/1000/57055/5955/0/51100",
  );
  cek(
    "pembatalannya di bulan ini",
    await ringkas(await kini(), { macam: "SALE" }),
    "1/0/-10000/-1100/0/-11100/0/0/-11100",
  );

  // nota pukul 23.30 kemarin menurut jam cabang = sudah atau belum berganti hari menurut UTC, harus tetap masuk kemarin
  const n3 = await nota("3", [{ method: "CASH", amount: "15000" }], "15000");
  const kemarin = addDays(ini, -1)!;
  const larut = new Date(startOfLocalDay(ini, branch.timezone)!.getTime() - 30 * 60_000);
  await prisma.document.update({ where: { id: n3.documentId }, data: { date: larut } });
  await prisma.journal.updateMany({ where: { refType: "POS_SALE", refNo: n3.number }, data: { date: larut } });
  const hari = async (a: string) => {
    const x = await lapor("penjualan", "penjualan", {
      ...(await konteks([branch.id], a, a)),
      values: { macam: "POS_SALE" },
    });
    return x.baris.find((b) => b.Nomor === n3.number)?.Tanggal;
  };
  cek("nota 23.30 masuk kemarin", await hari(kemarin), `${kemarin} 23:30`);
  cek("nota 23.30 tidak masuk hari ini", await hari(ini), undefined);
  cek("faktur tanpa jam", (await lapor("penjualan", "penjualan", await lalu())).baris[0].Tanggal, akhirLalu);

  // saringan dan pilihan
  const saring = async (values: Record<string, string>) =>
    (await lapor("penjualan", "penjualan-rincian", { ...(await konteks([branch.id], awalLalu, ini)), values })).n;
  cek(
    "saringan: semua/sales/pembuat/pembuat lain/pelanggan/barang B",
    [
      await saring({}),
      await saring({ sales: String(sales) }),
      await saring({ pembuat: String(userId) }),
      await saring({ pembuat: "999999999" }),
      await saring({ pihak: `${P}-P` }),
      await saring({ barang: `${P}-B` }),
    ].join("/"),
    "7/5/7/0/7/2",
  );

  // rekap: A terjual 10 + 4 + 3 (nota 1 pcs batal saling meniadakan), diretur 1 + 2; B terjual lalu batal, jadi hilang
  await prisma.item.update({ where: { id: d.barang[0].id }, data: { supplierId: d.supplier } });
  const rekap = async (slug: string, dari: string, sampai: string, values: Record<string, string> = {}) => {
    const x = await lapor("penjualan", slug, { ...(await konteks([branch.id], dari, sampai)), values });
    return x.baris
      .map((b) =>
        Object.entries(b)
          .filter(([k]) => !["Nama barang", "Satuan", "Kode"].includes(k))
          .map(([, v]) => (v === null ? "-" : /^-?[0-9.]+$/.test(v) ? Number(v) : v))
          .join("/"),
      )
      .join(", ")
      .replaceAll(`${P}-`, "");
  };
  // kode/terjual/diretur/penjualan/retur/bersih/HPP/laba/margin. A berbiaya 1.000 (harga pokok master ikut pembelian terakhir), B 900
  const semuaA = await rekap("per-item", awalLalu, ini);
  cek("per item", semuaA, "A/17/3/75500/14050/61450/14000/47450/77.22");
  cek(
    "per item: bulan lalu",
    await rekap("per-item", awalLalu, akhirLalu),
    "A/10/0/40500/0/40500/10000/30500/75.31, B/2/0/10000/0/10000/1800/8200/82",
  );
  cek(
    "per item: B hanya pembatalan",
    await rekap("per-item", awalIni, ini, { barang: `${P}-B` }),
    "B/-2/0/-10000/0/-10000/-1800/-8200/82",
  );
  cek("per supplier", await rekap("per-supplier", awalLalu, ini), semuaA.replace("A/17/3", "Supplier uji/1"));
  cek(
    "per supplier: bulan lalu",
    (await rekap("per-supplier", awalLalu, akhirLalu)).replace(/[/][^,]*/g, ""),
    "Supplier uji, Tanpa supplier",
  );
  cek("tanpa supplier", (await rekap("per-item", awalLalu, akhirLalu, { supplier: "tanpa" })).split("/")[0], "B");
  cek(
    "menurut supplier",
    (await rekap("per-item", awalLalu, akhirLalu, { supplier: String(d.supplier) })).split("/")[0],
    "A",
  );
  cek(
    "asal kasir: retur ikut asal notanya",
    (await rekap("per-item", awalLalu, ini, { macam: "POS_SALE" })).split("/").slice(0, 5).join("/"),
    "A/7/2/35000/10000",
  );
  cek("urut nama", (await rekap("per-item", awalLalu, akhirLalu, { urut: "nama" })).replace(/[/][^,]*/g, ""), "A, B");

  const { def } = findReport("penjualan", "penjualan")!;
  const pembuat = def.filters.find((f) => f.name === "pembuat")!;
  if (pembuat.type !== "select" || typeof pembuat.options !== "function") throw new Error("bentuk saringan berubah");
  const pilihan = await pembuat.options(prisma, [{ id: branch.id }]);
  cek("pilihan kasir hanya dari cabang itu", pilihan.map((o) => o.value).join(), String(userId));

  await jual(d, d.B, "9000");
  for (const [nama, x] of [
    ["bulan lalu", await lalu()],
    ["bulan ini", await kini()],
    ["kemarin", await konteks([branch.id], kemarin, kemarin)],
    ["dua cabang", await konteks([branch.id, d.B.ctx.branch.id], awalLalu, ini)],
  ] as const) {
    // sisa DP hanya bisa dibandingkan dengan akunnya bila periodenya memuat semua pesanan; di sini tidak ada pesanan
    cek(`${nama}: laporan = buku besar`, (await laporanJualTidakCocok(x)).join("; "), "");
  }
}

async function hapus() {
  await prisma.documentSales.deleteMany({ where: { document: { branch: { code: { startsWith: P } } } } });
  await prisma.salesperson.deleteMany({ where: { code: { startsWith: P } } });
  await bersihkan(P);
}

main()
  .catch((e) => {
    hitung.gagal++;
    console.error(e);
  })
  .finally(async () => {
    await hapus().catch((e) => {
      hitung.gagal++;
      console.error(e);
    });
    console.log(hitung.gagal ? `${hitung.gagal} GAGAL` : "SEMUA LULUS");
    process.exitCode = hitung.gagal ? 1 : 0;
    await prisma.$disconnect();
  });
