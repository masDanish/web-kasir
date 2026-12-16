// Uji poin pelanggan: aturan, perolehan, dipakai membayar di kasir, retur, pembatalan, dan koreksi (Modul 10).
// Cabang uji UJI10Q, dihapus otomatis.   npx tsx prisma/uji/test-poin.ts [jumlah langkah acak] [benih]
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { Prisma } from "../../src/generated/prisma/client";
import { localDate } from "../../src/lib/core/dates";
import { prisma } from "../../src/lib/core/prisma";
import {
  adjustPoints,
  earnedPoints,
  lockPoints,
  parsePointRule,
  pointBalance,
  postPoints,
  returnPoints,
  type PointRule,
  type SalePoints,
} from "../../src/lib/points/points";
import { PosError } from "../../src/lib/pos/pos-pricing";
import { parseSale, postSale } from "../../src/lib/pos/pos-sale";
import { voidSale } from "../../src/lib/pos/pos-void";
import { loadReceipt } from "../../src/lib/pos/receipt";
import { openShift, shiftSummary } from "../../src/lib/pos/shift";
import { PurchaseError } from "../../src/lib/purchase/purchase";
import { postSalesInvoice, saveSalesInvoice, voidSalesInvoice } from "../../src/lib/sales/sales-invoice";
import {
  loadSold,
  parseSalesReturn,
  postSalesReturn,
  quoteSalesReturn,
  voidSalesReturn,
} from "../../src/lib/sales/sales-return";
import { parseSalesDraft } from "../../src/lib/sales/sales";
import { postStockIn, StockError } from "../../src/lib/stock/stock";
import { duaBulan, konteks, laporanJualTidakCocok } from "./periksa-laporan";
import { siapkanKeuangan } from "./uji-keuangan-data";
import { bersihkan, cek, denganPoin, hitung, saldo, tolak, tx } from "./uji-stok-data";

const P = "UJI10Q";
const D = Prisma.Decimal;
const ATURAN: PointRule = { active: true, earnPer: "10000", payValue: "100" };
const LANGKAH = Number(process.argv[2] ?? 150);
let s = Number(process.argv[3] ?? 77);
const acak = () => {
  s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const bulat = (a: number, b: number) => a + Math.floor(acak() * (b - a + 1));
const pilih = <T>(x: readonly T[]): T => x[Math.floor(acak() * x.length)];

/** Retur bertahap dengan angka acak harus berjumlah tepat sama dengan poin dan uang penjualannya. */
function ujiHitungan() {
  const e = (base: string, total = base, paid = "0") =>
    earnedPoints(ATURAN, { base: new D(base), total: new D(total), paidByPoint: new D(paid) });
  cek("perolehan", [e("9999.99"), e("10000"), e("19999"), e("0"), e("100000", "111000")].join(), "0,1,1,0,10");
  cek(
    "bagian yang dibayar poin tidak menghasilkan poin",
    [e("50000", "50000", "20000"), e("50000", "50000", "50000")].join(),
    "3,0",
  );
  cek("aturan mati", earnedPoints({ ...ATURAN, active: false }, { base: new D(1e6), total: new D(1e6) }), 0);
  let salah = "";
  for (let i = 0; i < 3000 && !salah; i++) {
    const nilai = pilih(["1", "100", "333.33", "1000"]);
    const spent = bulat(0, 40);
    const spentValue = new D(nilai).mul(spent);
    const total = spentValue.add(pilih([0, bulat(1, 90000), bulat(1, 500)]));
    if (total.isZero()) continue;
    let x: SalePoints = {
      earned: bulat(0, 30),
      earnedBack: 0,
      spent,
      spentValue,
      spentBack: 0,
      total,
      returnedTotal: new D(0),
      returnedValue: new D(0),
      base: total,
      returnedBase: new D(0),
    };
    let uang = new D(0);
    while (x.returnedTotal.lt(total)) {
      const sisa = total.sub(x.returnedTotal);
      const r = acak() < 0.2 ? sisa : D.min(sisa, new D(bulat(1, 3000000)).div(100));
      const h = returnPoints(x, r);
      if (h.revoke < 0 || h.giveBack < 0 || h.value.isNegative() || h.value.gt(r))
        salah = `di luar batas ${JSON.stringify({ x, r, h })}`;
      uang = uang.add(r).sub(h.value);
      x = {
        ...x,
        earnedBack: x.earnedBack + h.revoke,
        spentBack: x.spentBack + h.giveBack,
        returnedTotal: x.returnedTotal.add(r),
        returnedValue: x.returnedValue.add(h.value),
      };
      if (new D(nilai).mul(x.spentBack).gt(x.returnedValue.add("0.01"))) salah = "poin kembali melebihi nilainya";
    }
    if (x.earnedBack !== x.earned || x.spentBack !== x.spent || !uang.eq(total.sub(spentValue)))
      salah ||= `tidak habis ${JSON.stringify(x)} uang ${uang}`;
  }
  cek("3000 retur bertahap: poin dan uang kembali tepat", salah, "");
}

async function main() {
  ujiHitungan();
  cek(
    "aturan dibaca",
    JSON.stringify(parsePointRule({ active: "on", earnPer: "10000", payValue: "" })),
    '{"active":true,"earnPer":"10000","payValue":"0"}',
  );
  await tolak("aturan aktif tanpa nilai", async () => parsePointRule({ active: "on", earnPer: "0" }), "lebih dari 0");

  const d = await siapkanKeuangan(P);
  const { A } = d;
  const { branch, userId } = A.ctx;
  const ids = { branch, userId };
  const ctxJual = { ...A.ctx, canPrice: false };
  const pelanggan = d.pelanggan;
  const barang = d.barang[0]; // harga jual 5.000
  const { id: shiftId } = await tx((t) => openShift(t, { branchId: branch.id, userId, openingCash: new D(1000000) }));
  await tx((t) =>
    postStockIn(t, {
      branch,
      refType: "PURCHASE",
      refNo: `${P}/M1`,
      date: new Date(),
      lines: [{ itemId: barang.id, warehouseId: A.gudang[0], qty: "5000", unitCost: "1000" }],
    }),
  );
  const saldoPoin = () => pointBalance(prisma, pelanggan);

  /** Nota kasir: qty barang Rp 5.000, sebagian dibayar poin, sisanya tunai. */
  const jual = (
    qty: number,
    poin = 0,
    x: { customerId?: number | null; clientKey?: string; tunai?: number } = {},
    aturan = ATURAN,
  ) => {
    const total = qty * 5000;
    const tunai = x.tunai ?? total - poin * Number(aturan.payValue);
    return denganPoin(aturan, (t) =>
      postSale(
        t,
        { branch, userId, canDiscount: false },
        parseSale({
          clientKey: x.clientKey ?? randomUUID(),
          warehouseId: A.gudang[0],
          customerId: x.customerId === undefined ? pelanggan : x.customerId,
          expectedTotal: String(total),
          payments: [
            ...(poin ? [{ method: "POINT", points: poin, amount: "999999" }] : []),
            ...(tunai > 0 ? [{ method: "CASH", amount: String(tunai) }] : []),
          ],
          lines: [{ itemUnitId: barang.pcs, qty: String(qty) }],
        }),
      ),
    );
  };
  const retur = async (id: number, qty: number) => {
    const sold = await loadSold(prisma, branch.id, id);
    const lines = [{ sourceLineId: sold.lines[0].id, qty: String(qty) }];
    const q = quoteSalesReturn(sold, lines);
    const r = await tx((t) =>
      postSalesReturn(
        t,
        ids,
        parseSalesReturn({ clientKey: randomUUID(), invoiceId: id, lines }),
        q.refund.isZero() ? null : { method: "CASH", bankId: null, reference: null, amount: q.refund.toFixed(2) },
      ),
    );
    return { ...r, q };
  };

  // ---- perolehan
  const n1 = await jual(5);
  cek("belanja 25.000 = 2 poin", `${n1.earned} ${await saldoPoin()}`, "2 2");
  const kunci = randomUUID();
  await jual(2, 0, { clientKey: kunci });
  cek(
    "klik ganda tidak menggandakan poin",
    `${(await jual(2, 0, { clientKey: kunci })).earned} ${await saldoPoin()}`,
    "1 3",
  );
  cek("tanpa pelanggan tidak dapat poin", (await jual(4, 0, { customerId: null })).earned, 0);
  await tx((t) => voidSale(t, A.ctx, { id: n1.documentId, reason: "uji" }));
  cek("batal nota mencabut poin", await saldoPoin(), 1);

  // ---- koreksi
  const koreksi = { clientKey: randomUUID(), customerId: pelanggan, points: 99, note: "saldo awal" };
  await tx((t) => adjustPoints(t, ids, koreksi));
  await tx((t) => adjustPoints(t, ids, koreksi));
  cek("koreksi sekali walau diulang", await saldoPoin(), 100);
  await tolak(
    "koreksi melebihi saldo",
    () => tx((t) => adjustPoints(t, ids, { ...koreksi, clientKey: randomUUID(), points: -101 })),
    "hanya 100",
  );

  // ---- dipakai membayar: total 20.000, 60 poin = 6.000, tunai 14.000
  await tolak("poin melebihi saldo", () => jual(20, 101), "Saldo poin tidak cukup: tersedia 100, diminta 101");
  await tolak("poin tanpa pelanggan", () => jual(4, 10, { customerId: null }), "harus memakai pelanggan terdaftar");
  await tolak("nilai poin melebihi total", () => jual(1, 60, { tunai: 0 }), "melebihi total");
  await tolak(
    "nilai tukar belum diisi",
    () => jual(4, 10, { tunai: 20000 }, { ...ATURAN, payValue: "0" }),
    "belum bisa dipakai",
  );
  await tolak("nilai dari browser diabaikan", () => jual(4, 60, { tunai: 1 }), "Pembayaran kurang 13999.00");
  const pot = () => saldo(branch.id, A.akun.KSR_POT);
  const n2 = await jual(4, 60);
  cek("60 poin dipakai, 1 poin didapat dari 14.000", `${n2.earned} ${await saldoPoin()}`, "1 41");
  cek("jurnal potongan", await pot(), "6000.00");
  const struk = await loadReceipt(prisma, { ...branch, name: "x" }, n2.documentId);
  cek(
    "struk: poin dan saldonya",
    JSON.stringify([struk?.points, struk?.payments]),
    '[{"earned":1,"spent":60,"balance":41},[{"label":"Poin","amount":"6000.00"},{"label":"Tunai","amount":"14000.00"}]]',
  );
  const tunai = async () => (await tx((t) => shiftSummary(t, shiftId))).expectedCash.toFixed(0);
  const laci = await tunai();

  // ---- retur: 1 dari 4 barang (5.000): 70% tunai = 3.500, 30% poin = 1.500 = 15 poin
  const r1 = await retur(n2.documentId, 1);
  cek(
    "retur sebagian: uang, poin kembali, poin dicabut",
    `${r1.refund} ${r1.q.pointValue} ${r1.q.pointsBack} ${r1.q.pointsRevoked}`,
    "3500 1500 15 1",
  );
  cek("saldo setelah retur", await saldoPoin(), 55);
  await tolak(
    "nota yang punya retur tidak bisa batal",
    () => tx((t) => voidSale(t, A.ctx, { id: n2.documentId, reason: "uji" })),
    "sudah punya retur",
  );
  await tx((t) => voidSalesReturn(t, ids, r1.id, "uji"));
  cek("batal retur: poin kembali seperti semula", await saldoPoin(), 41);
  const r2 = await retur(n2.documentId, 3);
  const r3 = await retur(n2.documentId, 1);
  cek(
    "retur habis: uang 14.000, poin 60",
    `${r2.refund.add(r3.refund)} ${r2.q.pointsBack + r3.q.pointsBack}`,
    "14000 60",
  );
  cek("saldo seperti sebelum nota", await saldoPoin(), 100);
  cek("laci tidak disentuh retur", await tunai(), laci);
  cek(
    "potongan poin sudah dibalik (akun jual dan kasir)",
    Number(await pot()) + Number(await saldo(branch.id, A.akun.RJ_POT)),
    0,
  );
  const n3 = await jual(2, 100);
  cek("lunas dengan poin saja", `${n3.earned} ${await saldoPoin()}`, "0 0");
  const { cashBack } = await tx((t) => voidSale(t, A.ctx, { id: n3.documentId, reason: "uji" }));
  cek("batal nota: poin kembali, bukan uang", `${cashBack} ${await saldoPoin()}`, "0 100");

  // ---- saldo minus
  const n4 = await jual(100); // 50 poin
  await jual(6, 150);
  cek("semua poin terpakai", await saldoPoin(), 1); // sisa 15.000 tunai menghasilkan 1 poin
  await tx((t) => voidSale(t, A.ctx, { id: n4.documentId, reason: "uji" }));
  cek("saldo boleh minus karena pembatalan", await saldoPoin(), -49);
  await tolak("saldo minus tidak bisa ditukar", () => jual(2, 1), "tersedia -49");

  // ---- faktur back office: kredit pun langsung dapat poin, tanpa pajak dan biaya lain
  const f = await tx((t) =>
    saveSalesInvoice(t, ctxJual, {
      id: null,
      clientKey: randomUUID(),
      orderId: null,
      dueDate: null,
      input: parseSalesDraft({
        customerId: pelanggan,
        warehouseId: A.gudang[0],
        date: localDate(new Date(), branch.timezone),
        taxMode: "EXCLUDE",
        taxRate: "11",
        otherCost: "9000",
        sales: [],
        lines: [{ itemUnitId: barang.pcs, qty: "9" }],
      }),
    }),
  );
  await denganPoin(ATURAN, (t) =>
    postSalesInvoice(t, ctxJual, { id: f.id, deposit: "0", payment: null, overrideCredit: false }),
  );
  cek("faktur 45.000 + pajak + biaya = 4 poin", await saldoPoin(), -45);
  const r4 = await retur(f.id, 1);
  cek("retur faktur mencabut poin", `${r4.q.pointsRevoked} ${await saldoPoin()}`, "1 -46");
  await tx((t) => voidSalesReturn(t, ids, r4.id, "uji"));
  await tx((t) => voidSalesInvoice(t, ctxJual, f.id, "uji"));
  cek("batal faktur", await saldoPoin(), -49);

  // ---- dua kasir memakai poin yang sama bersamaan: hanya satu yang berhasil
  await tx((t) => adjustPoints(t, ids, { clientKey: randomUUID(), customerId: pelanggan, points: 59, note: "uji" }));
  const pakai = (no: string) =>
    tx(async (t) => {
      await lockPoints(t, pelanggan, 10);
      await new Promise((r) => setTimeout(r, 100));
      await postPoints(t, { ...ids, date: new Date(), refNo: no }, { documentId: n1.documentId }, pelanggan, [
        { type: "PAY", points: -10 },
      ]);
    });
  const hasil = await Promise.allSettled([pakai("X1"), pakai("X2")]);
  cek(
    "poin yang sama tidak bisa dipakai dua kali",
    `${hasil.filter((h) => h.status === "fulfilled").length} ${await saldoPoin()}`,
    "1 0",
  );

  // ---- campuran acak, lalu semuanya dibatalkan: poin, potongan, dan piutang harus kembali ke awal
  await tx((t) => adjustPoints(t, ids, { clientKey: randomUUID(), customerId: pelanggan, points: 500, note: "uji" }));
  const awal = await saldoPoin();
  const potAwal = Number(await pot()) + Number(await saldo(branch.id, A.akun.RJ_POT));
  const baru = { gt: (await prisma.document.findFirstOrThrow({ orderBy: { id: "desc" } })).id };
  const dok = (type: "POS_SALE" | "SALES_RETURN") =>
    prisma.document.findMany({
      where: { type, status: "POSTED", branchId: branch.id, id: baru },
      orderBy: { id: "asc" },
    });
  const jumlah: Record<string, number> = {};
  const coba = async (nama: string, fn: () => Promise<unknown>) => {
    try {
      await fn();
      jumlah[nama] = (jumlah[nama] ?? 0) + 1;
    } catch (e) {
      if (![PosError, PurchaseError, StockError].some((K) => e instanceof K)) throw e;
    }
  };
  for (let i = 0; i < LANGKAH; i++) {
    const a = { ...ATURAN, payValue: pilih(["100", "333.33", "1000"]), earnPer: pilih(["5000", "12345"]) };
    const nama = pilih(["jual", "jual", "bayarPoin", "bayarPoin", "retur", "retur", "batalRetur", "batalJual"]);
    const qty = bulat(1, 9);
    await coba(nama, async () => {
      if (nama === "jual") return jual(qty, 0, {}, a);
      if (nama === "bayarPoin") return jual(qty, bulat(1, Math.floor((qty * 5000) / Number(a.payValue))), {}, a);
      const daftar = await dok(nama === "batalRetur" ? "SALES_RETURN" : "POS_SALE");
      if (daftar.length === 0) return;
      const x = pilih(daftar);
      if (nama === "retur") return retur(x.id, bulat(1, 4));
      if (nama === "batalRetur") return tx((t) => voidSalesReturn(t, ids, x.id, "acak"));
      return tx((t) => voidSale(t, A.ctx, { id: x.id, reason: "acak" }));
    });
  }
  console.log("acak:", JSON.stringify(jumlah));
  const poinBayar = await prisma.payment.groupBy({
    by: ["direction"],
    where: { branchId: branch.id, method: "POINT" },
    _sum: { amount: true },
  });
  const bersih = poinBayar.reduce((x, p) => x + Number(p._sum.amount) * (p.direction === "IN" ? 1 : -1), 0);
  cek(
    "potongan di buku = nilai pembayaran poin",
    (Number(await pot()) + Number(await saldo(branch.id, A.akun.RJ_POT))).toFixed(2),
    bersih.toFixed(2),
  );
  const { ini, awalLalu } = duaBulan(branch.timezone);
  cek(
    "laporan penjualan = buku besar",
    (await laporanJualTidakCocok(await konteks([branch.id], awalLalu, ini))).join("; "),
    "",
  );
  for (const x of await dok("SALES_RETURN")) await tx((t) => voidSalesReturn(t, ids, x.id, "akhir"));
  for (const x of await dok("POS_SALE")) await tx((t) => voidSale(t, A.ctx, { id: x.id, reason: "akhir" }));
  cek("semua dibatalkan: poin kembali", await saldoPoin(), awal);
  cek(
    "semua dibatalkan: potongan kembali",
    (Number(await pot()) + Number(await saldo(branch.id, A.akun.RJ_POT))).toFixed(2),
    potAwal.toFixed(2),
  );
}

main()
  .finally(() => bersihkan(P))
  .then(() => console.log(hitung.gagal ? `${hitung.gagal} GAGAL` : "SEMUA LULUS"))
  .finally(() => prisma.$disconnect());
