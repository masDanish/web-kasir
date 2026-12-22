// Uji aturan yang disamakan dengan iPOS 4.0.9.0 pada 2026-12-16: tipe potongan pelanggan, item tanpa poin, masa berlaku poin,
// dan sandi harga pokok. Cabang uji UJIIKUT, dihapus otomatis.   npx tsx prisma/uji/test-ikut-ipos.ts
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { Prisma } from "../../src/generated/prisma/client";
import { localDate } from "../../src/lib/core/dates";
import { prisma } from "../../src/lib/core/prisma";
import { encodeCost, parseCostCode } from "../../src/lib/label/cost-code";
import { LabelError } from "../../src/lib/label/label";
import { pointLedger, type PointRow } from "../../src/lib/points/ledger";
import {
  customerLedger,
  earnedPoints,
  expiryOf,
  lockPoints,
  parsePointRule,
  pointBalance,
  pointBalances,
  type PointRule,
} from "../../src/lib/points/points";
import { parseRedeem, postRedeem } from "../../src/lib/points/redeem";
import { parseCart, priceCart } from "../../src/lib/pos/pos-pricing";
import { parseSale, postSale } from "../../src/lib/pos/pos-sale";
import { loadReceipt } from "../../src/lib/pos/receipt";
import { openShift } from "../../src/lib/pos/shift";
import { parseSalesDraft } from "../../src/lib/sales/sales";
import { postSalesInvoice, saveSalesInvoice } from "../../src/lib/sales/sales-invoice";
import { postSalesOrder, saveSalesOrder } from "../../src/lib/sales/sales-order";
import { loadSold, parseSalesReturn, postSalesReturn, quoteSalesReturn } from "../../src/lib/sales/sales-return";
import { postStockIn } from "../../src/lib/stock/stock";
import { siapkanKeuangan } from "./uji-keuangan-data";
import { bersihkan, cek, denganPoin, hitung, tolak, tx } from "./uji-stok-data";

const P = "UJIIKUT";
const D = Prisma.Decimal;
const HARI = 86_400_000;

function ujiSaldoPoin() {
  console.log("-- hitungan saldo poin");
  const mulai = new Date("2026-01-01T05:00:00Z").getTime();
  const h = (n: number) => new Date(mulai + n * HARI);
  let id = 0;
  const g = (hari: number, points: number, x: Partial<PointRow> & { berlaku?: number } = {}): PointRow => ({
    id: ++id,
    date: h(hari),
    points,
    expiresAt: x.berlaku === undefined ? null : h(hari + x.berlaku),
    reversesId: x.reversesId ?? null,
    documentId: x.documentId ?? null,
    sourceDocumentId: x.sourceDocumentId ?? null,
  });
  const s = (rows: PointRow[], hari: number) => {
    const l = pointLedger(rows, h(hari));
    return `${l.balance} hangus ${l.expired}`;
  };
  const dua = [g(0, 10, { berlaku: 30 }), g(10, 5, { berlaku: 30 })];
  cek("belum ada yang hangus", s(dua, 29), "15 hangus 0");
  cek("kelompok pertama hangus", s(dua, 30), "5 hangus 10");
  cek("semua hangus", s(dua, 40), "0 hangus 15");
  const pakai = [...dua, g(20, -8)];
  cek("yang lebih dulu hangus dipakai lebih dulu", s(pakai, 30), "5 hangus 2");
  cek("poin koreksi tidak hangus", s([g(0, 7), g(0, 3, { berlaku: 5 })], 100), "7 hangus 3");
  const batalPakai = [...pakai, g(21, 8, { reversesId: pakai[2].id })];
  cek("pemakaian dibatalkan: kembali dengan masa semula", s(batalPakai, 22), "15 hangus 0");
  cek("lalu tetap hangus pada waktunya", s(batalPakai, 30), "5 hangus 10");
  const beli = g(0, 10, { berlaku: 30, documentId: 900 });
  const lain = g(1, 4, { berlaku: 300, documentId: 901 });
  cek("penjualan batal sebelum hangus", s([beli, lain, g(5, -10, { reversesId: beli.id })], 6), "4 hangus 0");
  cek(
    "penjualan batal sesudah poinnya hangus: poin lain tidak ikut dicabut",
    s([beli, lain, g(40, -10, { reversesId: beli.id })], 41),
    "4 hangus 10",
  );
  cek(
    "retur sesudah poinnya hangus juga tidak mencabut poin lain",
    s([beli, lain, g(40, -6, { sourceDocumentId: 900, documentId: 902 })], 41),
    "4 hangus 10",
  );
  const habis = [beli, g(2, -10), g(3, -10, { reversesId: beli.id })];
  cek("poin sudah dipakai lalu penjualannya batal: minus", s(habis, 4), "-10 hangus 0");
  cek("minus dilunasi poin berikutnya", s([...habis, g(5, 12, { berlaku: 30 })], 6), "2 hangus 0");
  const n = pointLedger(dua, h(12));
  cek("yang hangus berikutnya", `${n.next?.points} ${n.next?.at.toISOString()}`, `10 ${h(30).toISOString()}`);

  // tanpa masa berlaku, saldo selalu sama dengan jumlah gerakannya
  let benih = 5;
  const acak = (m: number) => (benih = (benih * 48271) % 2147483647) % m;
  let salah = "";
  for (let k = 0; k < 400 && !salah; k++) {
    const rows: PointRow[] = [];
    const terbalik = new Set<number>();
    for (let i = 0; i < 25; i++) {
      const asal = rows.filter((r) => r.reversesId === null && !terbalik.has(r.id));
      const t = asal[acak(Math.max(asal.length, 1))];
      if (t && acak(3) === 0) {
        terbalik.add(t.id);
        rows.push(g(i, -t.points, { reversesId: t.id }));
      } else if (t && t.points > 0 && acak(4) === 0)
        rows.push(g(i, -1 - acak(t.points), { sourceDocumentId: t.documentId ?? undefined }));
      else rows.push(g(i, acak(2) ? 1 + acak(20) : -1 - acak(15), { documentId: 1000 + i }));
    }
    const l = pointLedger(rows, h(100));
    let jumlah = 0;
    for (const r of rows) {
      jumlah += r.points;
      if (l.after.get(r.id) !== jumlah) salah ||= `putaran ${k} gerakan ${r.id}: ${l.after.get(r.id)} bukan ${jumlah}`;
    }
  }
  cek("400 riwayat acak tanpa masa berlaku = jumlah gerakan", salah, "");
}

async function ujiSandi() {
  console.log("-- sandi harga pokok");
  const kode = parseCostCode([..."kmnpqrstuv"]);
  cek("huruf dijadikan besar", kode, "KMNPQRSTUV");
  cek("12.500", encodeCost(kode, new D(12500)), "MNRKK");
  cek("dibulatkan ke rupiah", encodeCost(kode, new D("999.5")), "MKKK");
  cek("harga pokok 0 tidak ditulis", encodeCost(kode, new D(0)), null);
  cek("sandi belum diatur", encodeCost(null, new D(5)), null);
  for (const [nama, huruf, pesan] of [
    ["huruf kembar", "KMNPQRSTUK", "dipakai dua kali"],
    ["bukan huruf", "KMNPQRSTU1", "Angka 9"],
    ["kurang", "KMN", "isi satu huruf"],
  ]) {
    let hasil = "diterima";
    try {
      parseCostCode([...huruf]);
    } catch (e) {
      hasil = e instanceof LabelError && e.message.includes(pesan) ? pesan : String(e);
    }
    cek(nama, hasil, pesan);
  }
}

async function main() {
  ujiSaldoPoin();
  await ujiSandi();
  await bersihkan(P);
  await prisma.customerGroup.deleteMany({ where: { name: { startsWith: P } } });
  const d = await siapkanKeuangan(P);
  const { A } = d;
  const { branch, userId } = A.ctx;
  const ctx = { ...A.ctx, canPrice: false };
  const [a, b] = d.barang; // harga jual 5.000
  await tx((t) => openShift(t, { branchId: branch.id, userId, openingCash: new D(0) }));
  await tx((t) =>
    postStockIn(t, {
      branch,
      refType: "PURCHASE",
      refNo: `${P}/M1`,
      date: new Date(),
      lines: [a, b].map((x) => ({ itemId: x.id, warehouseId: A.gudang[0], qty: "5000", unitCost: "1000" })),
    }),
  );

  console.log("-- tipe potongan pelanggan");
  // susunan yang dicoba di iPOS: grup 10%, potongan grup itu di item 7%, jual 3 x 10.000
  const grup = await prisma.customerGroup.create({ data: { name: `${P}-gold`, discount: "10" } });
  await prisma.itemPrice.updateMany({ where: { itemUnitId: b.pcs }, data: { price: "10000" } });
  await prisma.groupDiscount.create({ data: { itemId: b.id, groupId: grup.id, discount: "7" } });
  const tipe = (discountType: "GROUP_LINE" | "GROUP_INVOICE" | "ITEM_LIST") =>
    prisma.customer.update({ where: { id: d.pelanggan }, data: { groupId: grup.id, discountType } });
  const keranjang = async (discount: string | null = null) => {
    const c = await priceCart(
      prisma,
      { ...parseCart({ customerId: d.pelanggan, lines: [{ itemUnitId: b.pcs, qty: "3" }] }), discount },
      { timezone: branch.timezone, at: new Date(), canDiscount: true },
    );
    return `${c.lines[0].discountTiers.join("+") || "-"} nota ${c.discount ?? "-"} = ${c.total}`;
  };
  await tipe("GROUP_LINE");
  cek("grup per item", await keranjang(), "10 nota - = 27000");
  await tipe("ITEM_LIST");
  cek("daftar item", await keranjang(), "7 nota - = 27900");
  await tipe("GROUP_INVOICE");
  cek("grup per faktur", await keranjang(), "- nota 10 = 27000");
  cek("diskon nota yang diketik menggantikannya", await keranjang("5"), "- nota 5 = 28500");
  cek("diskon nota 0 berarti sengaja tanpa diskon", await keranjang("0"), "- nota 0 = 30000");

  console.log("-- penentuan harga jual dari Pengaturan Umum (2026-12-22)");
  // grup memakai harga level 2 = 8.000; item b memakai satu harga, jadi level tidak dibedakan sampai pengaturan menyala
  await prisma.customerGroup.update({ where: { id: grup.id }, data: { priceLevel: 2 } });
  await prisma.itemPrice.create({ data: { itemUnitId: b.pcs, level: 2, minQty: "1", price: "8000" } });
  const umum = await prisma.setting.findUnique({ where: { key: "umum" } });
  const pasang = (x: object) =>
    prisma.setting.upsert({
      where: { key: "umum" },
      update: { value: { ...((umum?.value as object) ?? {}), ...x } },
      create: { key: "umum", value: x },
    });
  try {
    await pasang({ priceFromSettings: false, priceModes: { POS: "BY_LEVEL", SALE: "BY_LEVEL", ORDER: "BY_LEVEL" } });
    cek("pengaturan mati: harga dari master item", await keranjang("0"), "- nota 0 = 30000");
    await pasang({ priceFromSettings: true, priceModes: { POS: "BY_LEVEL", SALE: "SINGLE", ORDER: "SINGLE" } });
    cek("kasir harga per level: level 2 grup", await keranjang("0"), "- nota 0 = 24000");
    await pasang({ priceFromSettings: true, priceModes: { POS: "SINGLE", SALE: "BY_LEVEL", ORDER: "SINGLE" } });
    cek("kasir satu harga: level 1", await keranjang("0"), "- nota 0 = 30000");
  } finally {
    if (umum) await prisma.setting.update({ where: { key: "umum" }, data: { value: umum.value ?? {} } });
    else await prisma.setting.delete({ where: { key: "umum" } });
    await prisma.itemPrice.deleteMany({ where: { itemUnitId: b.pcs, level: 2 } });
    await prisma.customerGroup.update({ where: { id: grup.id }, data: { priceLevel: 1 } });
  }

  const isi = (x: object = {}, qty = "3") =>
    parseSalesDraft({
      customerId: d.pelanggan,
      warehouseId: A.gudang[0],
      date: localDate(new Date(), branch.timezone),
      taxMode: "NONE",
      otherCost: "0",
      lines: [{ itemUnitId: b.pcs, qty, ...x }],
    });
  const draf = (input: ReturnType<typeof isi>, orderId: number | null = null) =>
    tx((t) => saveSalesInvoice(t, ctx, { id: null, clientKey: randomUUID(), orderId, dueDate: null, input }));
  const dok = (id: number) => prisma.document.findUniqueOrThrow({ where: { id }, include: { lines: true } });
  const ringkas = async (id: number) => {
    const x = await dok(id);
    return `${x.discount ?? "-"} ${x.total}`;
  };
  const f = await draf(isi());
  cek("draf faktur: total sudah dipotong, isiannya tetap kosong", await ringkas(f.id), "- 27000");
  // tanpa poin: aturan poin di database yang dipakai bisa aktif dan mengganggu hitungan saldo di bawah
  await denganPoin({ active: false, earnPer: "0", payValue: "0", validDays: 0 }, (t) =>
    postSalesInvoice(t, ctx, { id: f.id, deposit: "0", payment: null, overrideCredit: false }),
  );
  cek("faktur terposting menyimpan diskon notanya", await ringkas(f.id), "10 27000");
  const sold = await loadSold(prisma, branch.id, f.id);
  cek(
    "retur 1 dari 3 memakai harga setelah potongan nota",
    quoteSalesReturn(
      sold,
      parseSalesReturn({
        clientKey: randomUUID(),
        invoiceId: f.id,
        lines: [{ sourceLineId: sold.lines[0].id, qty: "1" }],
      }).lines,
    ).total,
    "9000",
  );
  const so = await tx((t) => saveSalesOrder(t, ctx, { id: null, clientKey: randomUUID(), input: isi() }));
  await tx((t) => postSalesOrder(t, ctx, so.id));
  cek("pesanan terposting menyimpan diskon notanya", await ringkas(so.id), "10 27000");
  await prisma.customerGroup.update({ where: { id: grup.id }, data: { discount: "50" } });
  const baris = (await dok(so.id)).lines[0].id;
  const dariSo = await draf({ ...isi({ sourceLineId: baris }, "1"), discount: "10" }, so.id);
  cek("faktur dari pesanan memakai diskon pesanannya", await ringkas(dariSo.id), "10 9000");
  const tanpa = await draf(isi({ sourceLineId: baris }, "1"), so.id);
  cek("diskon pesanan dikosongkan: potongan grup baru tidak masuk sendiri", await ringkas(tanpa.id), "- 10000");
  await prisma.customer.update({ where: { id: d.pelanggan }, data: { groupId: null } });

  console.log("-- item tanpa poin");
  const aturan: PointRule = { active: true, earnPer: "10000", payValue: "100", validDays: 30 };
  await prisma.item.update({ where: { id: a.id }, data: { noPoints: true } });
  const jual = (lines: { itemUnitId: number; qty: string }[], total: number, rule = aturan) =>
    denganPoin(rule, (t) =>
      postSale(
        t,
        { branch, userId, canDiscount: false },
        parseSale({
          clientKey: randomUUID(),
          warehouseId: A.gudang[0],
          customerId: d.pelanggan,
          expectedTotal: String(total),
          payments: [{ method: "CASH", amount: String(total) }],
          lines,
        }),
      ),
    );
  const campur = await jual(
    [
      { itemUnitId: a.pcs, qty: "10" },
      { itemUnitId: b.pcs, qty: "3" },
    ],
    80000,
  );
  cek("50.000 tanpa poin + 30.000 = 3 poin", campur.earned, 3);
  cek("hanya barang tanpa poin", (await jual([{ itemUnitId: a.pcs, qty: "10" }], 50000)).earned, 0);
  const retur = async (id: number, line: number, qty: string) => {
    const s = await loadSold(prisma, branch.id, id);
    const input = parseSalesReturn({
      clientKey: randomUUID(),
      invoiceId: id,
      lines: [{ sourceLineId: s.lines[line].id, qty }],
    });
    const q = quoteSalesReturn(s, input.lines);
    await tx((t) =>
      postSalesReturn(t, { branch, userId }, input, {
        method: "CASH",
        bankId: null,
        reference: null,
        amount: q.refund.toFixed(2),
      }),
    );
    return q.pointsRevoked;
  };
  cek("retur barang tanpa poin tidak mencabut poin", await retur(campur.documentId, 0, "10"), 0);
  cek("retur 1 dari 3 barang berpoin", await retur(campur.documentId, 1, "1"), 1);
  cek("retur sisanya mencabut sisanya", await retur(campur.documentId, 1, "2"), 2);
  cek("saldo nol", await pointBalance(prisma, d.pelanggan), 0);

  console.log("-- masa berlaku dan masa poin");
  const n = await jual([{ itemUnitId: b.pcs, qty: "5" }], 50000);
  const gerak = await prisma.pointMovement.findFirstOrThrow({ where: { documentId: n.documentId } });
  const akhir = localDate(new Date(gerak.expiresAt!.getTime() - 1), branch.timezone);
  cek("berlaku 30 hari penuh", akhir, localDate(new Date(gerak.date.getTime() + 30 * HARI), branch.timezone));
  cek("saldo di struk", (await loadReceipt(prisma, { ...branch, name: "Cabang A" }, n.documentId))?.points?.balance, 5);
  const lewat = new Date(gerak.expiresAt!.getTime());
  cek("sesaat sebelum hangus", await pointBalance(prisma, d.pelanggan, new Date(lewat.getTime() - 1)), 5);
  cek("hangus", await pointBalance(prisma, d.pelanggan, lewat), 0);
  await prisma.pointMovement.update({ where: { id: gerak.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
  cek("daftar saldo", (await pointBalances(prisma, [d.pelanggan])).get(d.pelanggan), 0);
  cek("tercatat hangus", (await customerLedger(prisma, d.pelanggan)).expired, 5);
  await tolak("poin hangus tidak bisa dipakai", () => tx((t) => lockPoints(t, d.pelanggan, 1)), "tersedia 0");
  const masa: PointRule = { ...aturan, earnFrom: "2026-01-01", earnTo: "2026-04-30" };
  const dapat = (day: string) => earnedPoints(masa, { base: new D(10000), total: new D(10000), day });
  cek(
    "masa pengumpulan, kedua ujungnya ikut",
    ["2025-12-31", "2026-01-01", "2026-04-30", "2026-05-01"].map(dapat).join(),
    "0,1,1,0",
  );
  cek("tanpa masa berlaku", expiryOf({ ...aturan, validDays: 0 }, new Date(), branch.timezone), null);
  cek(
    "aturan dibaca",
    JSON.stringify(parsePointRule({ active: "on", earnPer: "1000", validDays: "15", redeemTo: "2026-06-30" })),
    '{"active":true,"earnPer":"1000","payValue":"0","validDays":15,"redeemTo":"2026-06-30"}',
  );
  await tolak(
    "tanggal terbalik",
    async () => parsePointRule({ earnFrom: "2026-05-01", earnTo: "2026-04-01" }),
    "sebelum tanggal awal",
  );
  await tolak("masa berlaku salah", async () => parsePointRule({ validDays: "-1" }), "0 sampai 3650");
  await tolak(
    "menukar barang di luar masa tukar",
    () =>
      denganPoin({ ...aturan, redeemTo: "2020-01-01" }, (t) =>
        postRedeem(
          t,
          A.ctx,
          parseRedeem({
            clientKey: randomUUID(),
            customerId: d.pelanggan,
            warehouseId: A.gudang[0],
            expectedPoints: 1,
            lines: [{ itemUnitId: b.pcs, qty: 1 }],
          }),
        ),
      ),
    "di luar masa tukar",
  );
}

main()
  .catch((e) => {
    hitung.gagal++;
    console.error(e);
  })
  .finally(async () => {
    await prisma.groupDiscount.deleteMany({ where: { group: { name: { startsWith: P } } } });
    await bersihkan(P);
    await prisma.customerGroup.deleteMany({ where: { name: { startsWith: P } } });
    await prisma.$disconnect();
    console.log(hitung.gagal ? `${hitung.gagal} GAGAL` : "SEMUA LULUS");
    process.exitCode = hitung.gagal ? 1 : 0;
  });
