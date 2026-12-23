// Uji layanan penjualan back office, Modul 7. Memakai cabang uji sendiri (UJI6J), dihapus otomatis.
//   npx tsx prisma/uji/test-jual.ts
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { Prisma } from "../../src/generated/prisma/client";
import { JournalError } from "../../src/lib/accounting/journal";
import { journalLabel } from "../../src/lib/accounting/journal-view";
import { termOf } from "../../src/lib/core/app-settings";
import { localDate } from "../../src/lib/core/dates";
import { diskonBaris } from "../../src/lib/core/format";
import { loadReceipt } from "../../src/lib/pos/receipt";
import { konteks, lapor } from "./periksa-laporan";
import { orderState } from "../../src/lib/purchase/orders";
import { PosError } from "../../src/lib/pos/pos-pricing";
import { parseSale, postSale } from "../../src/lib/pos/pos-sale";
import { voidSale } from "../../src/lib/pos/pos-void";
import { prisma } from "../../src/lib/core/prisma";
import { parseMoneyInput, PurchaseError } from "../../src/lib/purchase/purchase";
import { reviseSalesDoc } from "../../src/lib/sales/revise";
import { parseSalesDraft, type SalesCtx } from "../../src/lib/sales/sales";
import {
  closeSalesOrder,
  deleteSalesOrder,
  moveSalesDeposit,
  postSalesOrder,
  salesDepositOf,
  saveSalesOrder,
  voidSalesOrder,
} from "../../src/lib/sales/sales-order";
import { customerReceivable, CreditLimitError, oldReceivable, receivableOf } from "../../src/lib/sales/receivable";
import {
  deleteSalesInvoice,
  postSalesInvoice,
  saveSalesInvoice,
  voidSalesInvoice,
} from "../../src/lib/sales/sales-invoice";
import {
  loadSold,
  parseSalesReturn,
  postSalesReturn,
  quoteSalesReturn,
  voidSalesReturn,
} from "../../src/lib/sales/sales-return";
import { openShift } from "../../src/lib/pos/shift";
import { loadReturnReceipt } from "../../src/lib/pos/receipt";
import { postStockIn, StockError, verifyBalances, verifyLayers } from "../../src/lib/stock/stock";

const D = Prisma.Decimal;
const U = "UJI6J";
type Tx = Prisma.TransactionClient;
let gagal = 0;
function cek(nama: string, hasil: unknown, harapan: unknown) {
  const ok = String(hasil) === String(harapan);
  if (!ok) gagal++;
  console.log(`${ok ? "OK   " : "GAGAL"} ${nama}: ${hasil}${ok ? "" : ` (seharusnya ${harapan})`}`);
}
async function tolak(nama: string, fn: () => unknown, potongan: string) {
  try {
    await fn();
    gagal++;
    console.log(`GAGAL ${nama}: seharusnya ditolak`);
  } catch (e) {
    const ok =
      (e instanceof PosError || e instanceof PurchaseError || e instanceof JournalError || e instanceof StockError) &&
      e.message.includes(potongan);
    if (!ok) gagal++;
    console.log(`${ok ? "OK   " : "GAGAL"} ${nama}: ${e instanceof Error ? e.message : String(e)}`);
  }
}

async function bersihkan() {
  const branch = { code: { startsWith: U } };
  const item = { code: { startsWith: U } };
  const document = { branch };
  await prisma.depositUsage.deleteMany({ where: { orderDocument: { branch } } });
  await prisma.returnOffset.deleteMany({ where: { returnDocument: { branch } } });
  await prisma.paymentAllocation.deleteMany({ where: { payment: { branch } } });
  await prisma.payment.deleteMany({ where: { branch } });
  await prisma.documentLineComponent.deleteMany({ where: { documentLine: { document } } });
  // aturan poin di database yang dipakai bisa aktif, jadi penjualan uji ikut mendapat poin
  await prisma.pointMovement.deleteMany({ where: { branch, reversesId: { not: null } } });
  await prisma.pointMovement.deleteMany({ where: { branch } });
  await prisma.documentSales.deleteMany({ where: { document } });
  await prisma.documentLine.deleteMany({ where: { document } });
  await prisma.document.deleteMany({ where: { branch } });
  await prisma.cashierShift.deleteMany({ where: { branch } });
  await prisma.journalLine.deleteMany({ where: { journal: { branch } } });
  await prisma.journal.deleteMany({ where: { branch, reversesId: { not: null } } });
  await prisma.journal.deleteMany({ where: { branch } });
  const refs = await prisma.stockMovement.findMany({
    where: { item },
    select: { refType: true, refNo: true },
    distinct: ["refType", "refNo"],
  });
  for (const r of refs) await prisma.stockPosting.deleteMany({ where: r });
  await prisma.stockLayerUsage.deleteMany({ where: { movement: { item } } });
  await prisma.stockMovement.deleteMany({ where: { item } });
  await prisma.stockLayer.deleteMany({ where: { item } });
  await prisma.stockBalance.deleteMany({ where: { item } });
  await prisma.promoItem.deleteMany({ where: { promo: { name: { startsWith: U } } } });
  await prisma.promo.deleteMany({ where: { name: { startsWith: U } } });
  await prisma.assemblyPart.deleteMany({ where: { assembly: item } });
  await prisma.itemPrice.deleteMany({ where: { itemUnit: { item } } });
  await prisma.itemUnit.deleteMany({ where: { item } });
  await prisma.item.deleteMany({ where: item });
  await prisma.unit.deleteMany({ where: { name: { startsWith: U } } });
  await prisma.customer.deleteMany({ where: { code: { startsWith: U } } });
  await prisma.salesperson.deleteMany({ where: { code: { startsWith: U } } });
  await prisma.bank.deleteMany({ where: { name: { startsWith: U } } });
  await prisma.accountMapping.deleteMany({ where: { branch } });
  await prisma.account.deleteMany({ where: { code: { startsWith: U } } });
  await prisma.numberSequence.deleteMany({ where: { branch } });
  await prisma.warehouse.deleteMany({ where: { branch } });
  await prisma.user.deleteMany({ where: { username: { startsWith: U.toLowerCase() } } });
  await prisma.role.deleteMany({ where: { name: { startsWith: U } } });
  await prisma.branch.deleteMany({ where: branch });
}

async function main() {
  await bersihkan();
  const cab = await prisma.branch.create({ data: { code: U, name: "Cabang uji" } });
  const lain = await prisma.branch.create({ data: { code: `${U}B`, name: "Cabang uji lain" } });
  const gd = await prisma.warehouse.create({ data: { code: `${U}-GD`, name: "Gudang uji", branchId: cab.id } });
  const gdLain = await prisma.warehouse.create({ data: { code: `${U}-GL`, name: "Gudang lain", branchId: lain.id } });
  const role = await prisma.role.create({ data: { name: U, permissions: [] } });
  const user = await prisma.user.create({
    data: { username: `${U.toLowerCase()}a`, passwordHash: "-", roleId: role.id },
  });
  const akun: Record<string, number> = {};
  const KUNCI = [
    "SO_KAS",
    "SO_DP",
    "JUAL_TUNAI",
    "JUAL_KREDIT",
    "JUAL_DEBIT",
    "JUAL_KK",
    "JUAL_POT",
    "JUAL_PAJAK",
    "JUAL_BIAYA",
    "JUAL_KOMISI",
    "ITEM_PERS",
    "ITEM_HPP",
    "ITEM_JUAL",
    "ITEM_JASA",
    "RJ_TUNAI",
    "RJ_POT",
    "RJ_PAJAK",
    "RJ_KOMISI",
    "KSR_TUNAI",
    "KSR_KOMISI",
  ];
  for (const k of [...KUNCI, "BANK"]) {
    akun[k] = (await prisma.account.create({ data: { code: `${U}-${k}`, name: k, type: "ASSET" } })).id;
    if (k !== "BANK") await prisma.accountMapping.create({ data: { branchId: cab.id, key: k, accountId: akun[k] } });
  }
  await prisma.accountMapping.create({ data: { branchId: cab.id, key: "RJ_KREDIT", accountId: akun.JUAL_KREDIT } }); // akun piutang yang sama
  const bank = await prisma.bank.create({ data: { name: `${U}-bank`, debitAccountId: akun.BANK } });
  const plg = await prisma.customer.create({ data: { code: `${U}-P`, name: "Pelanggan uji" } });
  const plg2 = await prisma.customer.create({ data: { code: `${U}-Q`, name: "Pelanggan dua" } });
  const orang: number[] = [];
  for (const i of [1, 2, 3, 4, 5])
    orang.push(
      (
        await prisma.salesperson.create({
          data: { code: `${U}-S${i}`, name: `Sales ${i}`, commissionSystem: "INVOICE_TOTAL", commissionRate: "1" },
        })
      ).id,
    );
  const pcs = await prisma.unit.create({ data: { name: `${U}-pcs` } });
  const dus = await prisma.unit.create({ data: { name: `${U}-dus` } });
  const mk = async (
    code: string,
    harga: string,
    x: { useSerial?: boolean; discount?: string; type?: "ASSEMBLY" | "SERVICE" } = {},
  ) => {
    const it = await prisma.item.create({
      data: {
        code: `${U}-${code}`,
        name: code,
        costPrice: "900",
        ...x,
        units: {
          create: [
            { unitId: pcs.id, conversion: "1", prices: { create: { price: harga } } },
            { unitId: dus.id, conversion: "12" },
          ],
        },
      },
      include: { units: { orderBy: { conversion: "asc" } } },
    });
    return { id: it.id, unit: it.units[0].id, dus: it.units[1].id };
  };
  const A = await mk("A", "5000");
  const B = await mk("B", "10000", { discount: "10" });

  const ctx: SalesCtx = {
    branch: { id: cab.id, code: cab.code, timezone: cab.timezone },
    userId: user.id,
    canPrice: false,
  };
  const bos: SalesCtx = { ...ctx, canPrice: true };
  const ctxLain: SalesCtx = { ...ctx, branch: { id: lain.id, code: lain.code, timezone: lain.timezone } };
  const tx = <T>(fn: (t: Tx) => Promise<T>) => prisma.$transaction(fn, { timeout: 30_000, maxWait: 10_000 });
  const hariIni = localDate(new Date(), cab.timezone);
  const geser = (n: number) => localDate(new Date(Date.now() + n * 86_400_000), cab.timezone);
  type Baris = { itemUnitId: number; qty: string; price?: string; discount?: string; serials?: string[] };
  const isi = (lines: Baris[], x: Record<string, unknown> = {}) =>
    parseSalesDraft({
      customerId: plg.id,
      warehouseId: gd.id,
      date: hariIni,
      lines,
      discount: "",
      otherCost: "0",
      taxMode: "NONE",
      note: "",
      sales: [],
      ...x,
    });
  const simpan = (
    lines: Baris[],
    x: Record<string, unknown> = {},
    o: { id?: number; kunci?: string; c?: SalesCtx } = {},
  ) =>
    tx((t) =>
      saveSalesOrder(t, o.c ?? ctx, { id: o.id ?? null, clientKey: o.kunci ?? randomUUID(), input: isi(lines, x) }),
    );
  const posting = (id: number) => tx((t) => postSalesOrder(t, ctx, id));
  const pesan = async (lines: Baris[], x: Record<string, unknown> = {}, c = ctx) => {
    const d = await simpan(lines, x, { c });
    await posting(d.id);
    return d;
  };
  const dok = (id: number) =>
    prisma.document.findUniqueOrThrow({
      where: { id },
      include: { lines: { orderBy: { lineNo: "asc" } }, sales: { orderBy: { position: "asc" } } },
    });
  const status = async (id: number) => orderState(await dok(id));
  const saldo = async (k: string) => {
    const r = await prisma.journalLine.aggregate({
      _sum: { debit: true, credit: true },
      where: { accountId: akun[k] },
    });
    return new D(r._sum.debit ?? 0).sub(r._sum.credit ?? 0).toFixed(0);
  };
  const tunai = (amount: string) => parseMoneyInput({ method: "CASH", amount });
  const transfer = (amount: string) => parseMoneyInput({ method: "TRANSFER", bankId: bank.id, amount });
  const dp = (id: number, money: ReturnType<typeof tunai>, seenBalance: string, kind: "PAY" | "RETURN" = "PAY") =>
    tx((t) => moveSalesDeposit(t, ctx, { id, kind, money, seenBalance }));
  const b1: Baris = { itemUnitId: A.unit, qty: "10" };

  console.log("-- 1. draf pesanan");
  const kunci = randomUUID();
  const kembar = await Promise.all([1, 2, 3].map(() => simpan([b1], {}, { kunci })));
  cek("simpan 3 kali bersamaan dengan kunci sama: satu pesanan", new Set(kembar.map((k) => k.id)).size, 1);
  const so = kembar[0];
  cek("nomor pesanan jual", /^0001\/PJ\/UJI6J\/\d{4}$/.test(so.number), true);
  await simpan(
    [b1, { itemUnitId: B.dus, qty: "2" }],
    { otherCost: "1000", taxMode: "EXCLUDE", taxRate: "11", sales: [orang[2], orang[0], orang[3], orang[1]] },
    { id: so.id },
  );
  const d1 = await dok(so.id);
  // 50.000 + (2 x 120.000 - 10%) 216.000 = 266.000; pajak 29.260; biaya 1.000
  cek(
    "ubah draf: nomor tetap, total dihitung server",
    `${d1.number === so.number} ${d1.subtotal} ${d1.tax} ${d1.total}`,
    "true 266000 29260 296260",
  );
  cek(
    "4 sales tersimpan sesuai urutan, komisi belum dihitung",
    `${d1.sales.map((s) => orang.indexOf(s.salespersonId) + 1).join()} ${d1.sales.map((s) => s.commission).join()}`,
    "3,1,4,2 0,0,0,0",
  );
  cek(
    "draf: diskon otomatis tidak disimpan sebagai diskon manual",
    `${d1.lines[1].discount} ${d1.lines[1].priceManual}`,
    "null false",
  );
  await tolak("5 sales", () => isi([b1], { sales: orang }), "Maksimal 4 sales");
  await tolak("sales yang sama dua kali", () => isi([b1], { sales: [orang[0], orang[0]] }), "lebih dari sekali");
  await tolak("tanpa pelanggan", () => simpan([b1], { customerId: null }), "Pilih pelanggan");
  await tolak("gudang cabang lain", () => simpan([b1], { warehouseId: gdLain.id }), "bukan milik cabang");
  await tolak("tanggal besok", () => simpan([b1], { date: geser(1) }), "hari ini");
  await tolak(
    "serial pada barang biasa",
    () => simpan([{ itemUnitId: A.unit, qty: "1", serials: ["X1"] }]),
    "tidak memakai nomor seri",
  );
  await tolak(
    "cabang lain mengubah",
    () => simpan([b1], { warehouseId: gdLain.id }, { id: so.id, c: ctxLain }),
    "tidak ditemukan",
  );
  await tolak(
    "kunci milik pengguna lain",
    () =>
      tx((t) =>
        saveSalesOrder(t, { ...ctx, userId: user.id + 1_000_000 }, { id: null, clientKey: kunci, input: isi([b1]) }),
      ),
    "Kunci dokumen",
  );
  const kirim = (deliveryDate: string | null, id: number | null = null) =>
    tx((t) => saveSalesOrder(t, ctx, { id, clientKey: randomUUID(), input: isi([b1]), deliveryDate }));
  const tk = await kirim(geser(3));
  const tglKirim = async () => (await dok(tk.id)).deliveryDate;
  cek("tanggal kirim boleh sesudah hari ini", localDate((await tglKirim())!, cab.timezone), geser(3));
  await kirim(null, tk.id);
  cek("tanggal kirim bisa dikosongkan lagi", await tglKirim(), null);
  await tolak("tanggal kirim sebelum tanggal pesanan", () => kirim(geser(-1), tk.id), "Tanggal kirim");
  await tx((t) => deleteSalesOrder(t, ctx, tk.id));
  await prisma.salesperson.update({ where: { id: orang[4] }, data: { active: false } });
  await tolak("sales nonaktif", () => simpan([b1], { sales: [orang[4]] }), "Sales tidak ditemukan atau nonaktif");
  const buang = await simpan([b1], { sales: [orang[0]] });
  await tx((t) => deleteSalesOrder(t, ctx, buang.id));
  cek("hapus draf", await prisma.document.count({ where: { id: buang.id } }), 0);

  console.log("-- 2. harga khusus di draf");
  const khusus = await simpan([{ ...b1, price: "4500", discount: "5" }], { discount: "2" }, { c: bos });
  await tolak("tanpa hak: harga khusus", () => simpan([{ ...b1, price: "4500" }]), "hak mengubah harga");
  await simpan([{ ...b1, qty: "20", price: "4500", discount: "5" }], { discount: "2" }, { id: khusus.id });
  const k1 = await dok(khusus.id);
  cek(
    "pengguna tanpa hak mengubah jumlah, harga khusus tetap",
    `${k1.lines[0].price} ${k1.lines[0].discount} ${k1.lines[0].priceManual} ${k1.total}`,
    "4500 5 true 83790",
  );
  await tolak(
    "tanpa hak: harga khusus diturunkan",
    () => simpan([{ ...b1, price: "4000", discount: "5" }], { discount: "2" }, { id: khusus.id }),
    "hak mengubah harga",
  );
  await tolak(
    "tanpa hak: harga khusus dipindah ke pelanggan lain",
    () => simpan([{ ...b1, price: "4500" }], { customerId: plg2.id }, { id: khusus.id }),
    "hak mengubah harga",
  );
  await posting(khusus.id);
  cek(
    "posting oleh pengguna tanpa hak: harga khusus tetap",
    `${(await dok(khusus.id)).lines[0].price} ${(await dok(khusus.id)).total}`,
    "4500 83790",
  );

  console.log("-- 3. posting");
  await prisma.itemPrice.updateMany({ where: { itemUnitId: A.unit }, data: { price: "5500" } });
  await tolak("harga master naik setelah draf disimpan", () => posting(so.id), "total 296260.00 menjadi 301810.00");
  await prisma.itemPrice.updateMany({ where: { itemUnitId: A.unit }, data: { price: "5000" } });
  await prisma.itemUnit.update({ where: { id: B.dus }, data: { conversion: "24" } });
  await tolak("isi dus berubah", () => posting(so.id), "isi satuan berubah");
  await prisma.itemUnit.update({ where: { id: B.dus }, data: { conversion: "12" } });
  await posting(so.id);
  const d2 = await dok(so.id);
  cek(
    "posting mengunci harga dan diskon yang dipakai",
    d2.lines.map((l) => `${l.price}/${l.discount}/${l.total}`).join(" "),
    "5000/null/50000 120000/10/216000",
  );
  cek("status", await status(so.id), "WAITING");
  cek(
    "pesanan tidak mengurangi stok dan tidak dijurnal",
    `${await prisma.stockMovement.count({ where: { itemId: { in: [A.id, B.id] } } })} ${await prisma.journal.count({ where: { branchId: cab.id } })}`,
    "0 0",
  );
  await tolak("posting dua kali", () => posting(so.id), "sudah diposting");
  await tolak("ubah setelah posting", () => simpan([b1], {}, { id: so.id }), "draf");
  await tolak("hapus setelah posting", () => tx((t) => deleteSalesOrder(t, ctx, so.id)), "tidak bisa dihapus");
  await tolak("cabang lain memposting", () => tx((t) => postSalesOrder(t, ctxLain, so.id)), "tidak ditemukan");

  console.log("-- 4. DP dari pelanggan");
  await tolak(
    "DP untuk draf",
    async () => {
      const x = await simpan([b1]);
      await dp(x.id, tunai("1"), "0");
    },
    "sudah diposting",
  );
  const p1 = await dp(so.id, tunai("100000"), "0");
  cek("DP pertama", `${p1.number === `${so.number}-DP1`} sisa ${p1.balance}`, "true sisa 100000");
  const ganda = await Promise.allSettled([1, 2].map(() => dp(so.id, transfer("50000"), "100000")));
  cek(
    "klik dua kali: satu yang tercatat",
    `${ganda.filter((g) => g.status === "fulfilled").length} sisa ${(await salesDepositOf(prisma, so.id)).balance}`,
    "1 sisa 150000",
  );
  cek(
    "jurnal DP: kas dan bank naik, uang muka di kredit",
    `${await saldo("SO_KAS")} ${await saldo("BANK")} ${await saldo("SO_DP")}`,
    "100000 50000 -150000",
  );
  const bayar = await prisma.payment.findUniqueOrThrow({ where: { id: p1.paymentId } });
  cek(
    "pembayaran mencatat pelanggan dan arah masuk",
    `${bayar.customerId === plg.id} ${bayar.supplierId} ${bayar.direction}`,
    "true null IN",
  );
  const jur = await prisma.journal.findFirstOrThrow({ where: { refNo: p1.number } });
  cek(
    "nama jurnal",
    `${journalLabel(jur.refType)} / ${journalLabel("SO_DP_RETURN")}`,
    "DP pesanan jual / Pengembalian DP pesanan jual",
  );
  await tolak("DP melebihi total", () => dp(so.id, tunai("146260.01"), "150000"), "Paling banyak 146260.00");
  await tolak(
    "kembali melebihi sisa",
    () => dp(so.id, tunai("150000.01"), "150000", "RETURN"),
    "Sisa DP hanya 150000.00",
  );
  await tolak(
    "cabang lain menerima DP",
    () => tx((t) => moveSalesDeposit(t, ctxLain, { id: so.id, kind: "PAY", money: tunai("1"), seenBalance: "150000" })),
    "tidak ditemukan",
  );
  await prisma.accountMapping.delete({ where: { branchId_key: { branchId: cab.id, key: "SO_DP" } } });
  await tolak("akun DP belum diatur", () => dp(so.id, tunai("1"), "150000"), "SO_DP");
  await prisma.accountMapping.create({ data: { branchId: cab.id, key: "SO_DP", accountId: akun.SO_DP } });
  cek("penolakan tidak meninggalkan pembayaran", await prisma.payment.count({ where: { branchId: cab.id } }), 2);

  console.log("-- 5. tutup dan batal");
  await tolak("tutup saat masih ada DP", () => tx((t) => closeSalesOrder(t, ctx, so.id, true)), "sisa DP 150000.00");
  await tolak(
    "batal saat masih ada DP",
    () => tx((t) => voidSalesOrder(t, ctx, so.id, "batal pesan")),
    "sisa DP 150000.00",
  );
  await dp(so.id, tunai("100000"), "150000", "RETURN");
  await dp(so.id, transfer("50000"), "50000", "RETURN");
  cek("DP kembali: semua akun nol", `${await saldo("SO_KAS")} ${await saldo("BANK")} ${await saldo("SO_DP")}`, "0 0 0");
  await tx((t) => closeSalesOrder(t, ctx, so.id, true));
  cek("ditutup", await status(so.id), "CLOSED");
  await tolak("DP setelah ditutup", () => dp(so.id, tunai("1"), "0"), "selesai atau ditutup");
  await tolak("tutup dua kali", () => tx((t) => closeSalesOrder(t, ctx, so.id, true)), "menunggu pengiriman");
  await tx((t) => closeSalesOrder(t, ctx, so.id, false));
  cek("dibuka lagi", await status(so.id), "WAITING");
  await tx((t) => voidSalesOrder(t, ctx, so.id, "batal pesan"));
  const batal = await dok(so.id);
  cek(
    "batal mencatat siapa dan alasan",
    `${batal.status} ${batal.voidedById === user.id} ${batal.voidReason}`,
    "VOID true batal pesan",
  );
  await tolak("batal dua kali", () => tx((t) => voidSalesOrder(t, ctx, so.id, "lagi")), "sudah dibatalkan");

  const akhir: string[] = [];
  for (let i = 0; i < 10; i++) {
    const x = await pesan([b1]);
    const aksi = [() => dp(x.id, tunai("1000"), "0"), () => tx((t) => voidSalesOrder(t, ctx, x.id, "bersamaan"))];
    const r = await Promise.allSettled((i % 2 ? aksi.reverse() : aksi).map((f) => f()));
    akhir.push(
      `${r.filter((y) => y.status === "fulfilled").length} ${(await dok(x.id)).status} ${(await salesDepositOf(prisma, x.id)).balance}`,
    );
  }
  cek(
    "DP bersamaan dengan batal, 10 kali: selalu tepat satu yang berhasil",
    akhir.filter((a) => a !== "1 VOID 0" && a !== "1 POSTED 1000").join(", ") || "sah",
    "sah",
  );

  console.log("-- 6. faktur dari pesanan: kirim sebagian");
  const J = await mk("J", "20000", { type: "SERVICE" });
  const R = await mk("R", "15000", { type: "ASSEMBLY" });
  await prisma.assemblyPart.createMany({
    data: [
      { assemblyId: R.id, componentId: A.id, qty: "2" },
      { assemblyId: R.id, componentId: B.id, qty: "1" },
    ],
  });
  const masuk = (refNo: string, itemId: number, qty: string, unitCost: string) =>
    tx((t) =>
      postStockIn(t, {
        branch: ctx.branch,
        refType: "ITEM_IN",
        refNo,
        date: new Date(),
        lines: [{ itemId, warehouseId: gd.id, qty, unitCost }],
      }),
    );
  await masuk(`${U}-M1`, A.id, "6", "3000");
  await masuk(`${U}-M2`, A.id, "100", "3100");
  await masuk(`${U}-M3`, B.id, "50", "7000");
  type IsiF = { x?: Record<string, unknown>; so?: number; id?: number; kunci?: string; tempo?: string; c?: SalesCtx };
  type BarisF = Baris & { sourceLineId?: number };
  const draf = (lines: BarisF[], o: IsiF = {}) =>
    tx((t) =>
      saveSalesInvoice(t, o.c ?? ctx, {
        id: o.id ?? null,
        clientKey: o.kunci ?? randomUUID(),
        orderId: o.so ?? null,
        dueDate: o.tempo ?? null,
        input: isi(lines, o.x),
      }),
    );
  type Uang = ReturnType<typeof tunai> | null;
  const post = (id: number, deposit = "0", payment: Uang = null, overrideCredit = false) =>
    tx((t) => postSalesInvoice(t, ctx, { id, deposit, payment, overrideCredit }));
  const faktur = async (lines: BarisF[], o: IsiF = {}, deposit = "0", payment: Uang = null) => {
    const d = await draf(lines, o);
    await post(d.id, deposit, payment);
    return d;
  };
  const batalkan = (id: number) => tx((t) => voidSalesInvoice(t, ctx, id, "salah input"));
  const stok = async (itemId: number) =>
    new D(
      (await prisma.stockBalance.findUnique({ where: { itemId_warehouseId: { itemId, warehouseId: gd.id } } }))?.qty ??
        0,
    ).toString();
  const akunSemua = async () =>
    (await Promise.all([...KUNCI, "BANK"].map(async (k) => `${k} ${await saldo(k)}`)))
      .filter((v) => !v.endsWith(" 0"))
      .join(", ") || "semua nol";
  const limit = (creditLimit: string, id = plg.id) =>
    prisma.customer.update({ where: { id }, data: { creditLimit, creditDays: 14 } });
  const piutang = async (id = plg.id) => (await customerReceivable(prisma, id)).toFixed(2);
  const bersihJurnal = async () => {
    await prisma.journalLine.deleteMany({ where: { journal: { branchId: cab.id } } });
    await prisma.journal.deleteMany({ where: { branchId: cab.id, reversesId: { not: null } } });
    await prisma.journal.deleteMany({ where: { branchId: cab.id } });
  };
  await limit("100000");
  await prisma.salesperson.update({
    where: { id: orang[1] },
    data: { commissionSystem: "SALE_PRICE", commissionByAmount: true, commissionRate: "0", commissionAmount: "100" },
  });

  const so2 = await pesan(
    [b1],
    { discount: "10", taxMode: "EXCLUDE", taxRate: "11", sales: [orang[0], orang[1]] },
    bos,
  );
  const brs = (await dok(so2.id)).lines[0].id;
  await dp(so2.id, tunai("10000"), "0");
  await bersihJurnal();
  // harga master naik dan promo tidak boleh mengubah harga pesanan
  await prisma.itemPrice.updateMany({ where: { itemUnitId: A.unit }, data: { price: "9999" } });
  const dariSo = {
    so: so2.id,
    x: { discount: "10", taxMode: "EXCLUDE", taxRate: "11", otherCost: "2000", sales: [orang[0], orang[1]] },
  };
  const f1 = await draf([{ ...b1, qty: "4", sourceLineId: brs }], dariSo);
  const e1 = await dok(f1.id);
  // 4 x 5.000 = 20.000 - 10% = 18.000; pajak 1.980; biaya 2.000
  cek(
    "faktur dari pesanan memakai harga pesanan, tanpa hak harga",
    `${/\/JL\//.test(f1.number)} ${e1.lines[0].price} ${e1.total}`,
    "true 5000 21980",
  );
  cek("jatuh tempo dari termin 14 hari", localDate(e1.dueDate!, cab.timezone), geser(14));
  cek("draf faktur belum mengubah pesanan", (await dok(so2.id)).lines[0].fulfilledQty, 0);
  const h1 = await post(f1.id, "10000", transfer("5000"));
  cek(
    "piutang = total - DP - bayar",
    `${h1.debt} ${(await receivableOf(prisma, f1.id)).balance} ${await piutang()}`,
    "6980 6980 6980.00",
  );
  cek(
    "pesanan 10 kirim 4: sisa 6",
    `${await status(so2.id)} sisa ${(await dok(so2.id)).lines.map((l) => l.qty.sub(l.fulfilledQty))}`,
    "PARTIAL sisa 6",
  );
  cek(
    "jurnal faktur lengkap",
    await akunSemua(),
    // komisi 219,80 + 400 dibayar dari kas dan menjadi beban (angka di sini dibulatkan ke rupiah)
    "SO_DP 10000, JUAL_TUNAI -620, JUAL_KREDIT 6980, JUAL_POT 2000, JUAL_PAJAK -1980, JUAL_BIAYA -2000, JUAL_KOMISI 620, ITEM_PERS -12000, ITEM_HPP 12000, ITEM_JUAL -20000, JUAL_DEBIT 0, BANK 5000".replace(
      "JUAL_DEBIT 0, ",
      "",
    ),
  );
  cek("HPP FIFO di baris dan stok berkurang", `${(await dok(f1.id)).lines[0].cost} ${await stok(A.id)}`, "12000 102");
  cek(
    "komisi penuh tiap sales: 1% dari total 21.980, dan 100 x 4 barang",
    (await dok(f1.id)).sales.map((s) => s.commission).join(" "),
    "219.8 400",
  );
  await tolak("posting dua kali", () => post(f1.id), "sudah diposting");
  await tolak(
    "kirim melebihi sisa",
    () => draf([{ ...b1, qty: "7", sourceLineId: brs }], dariSo),
    "melebihi sisa pesanan (6)",
  );
  await tolak(
    "dua baris bersama-sama melebihi sisa",
    () =>
      draf(
        [
          { ...b1, qty: "4", sourceLineId: brs },
          { ...b1, qty: "3", sourceLineId: brs },
        ],
        dariSo,
      ),
    "melebihi sisa",
  );
  await tolak(
    "barang di luar pesanan",
    () => draf([{ itemUnitId: B.unit, qty: "1", sourceLineId: brs }], dariSo),
    "berbeda dengan pesanan",
  );
  await tolak(
    "pelanggan lain",
    () => draf([{ ...b1, qty: "1", sourceLineId: brs }], { ...dariSo, x: { ...dariSo.x, customerId: plg2.id } }),
    "Pelanggan faktur harus sama",
  );
  await tolak(
    "batal pesanan yang sudah dikirim",
    () => tx((t) => voidSalesOrder(t, ctx, so2.id, "coba")),
    "sudah dikirim",
  );
  const f2a = await draf([{ ...b1, qty: "6", sourceLineId: brs }], dariSo);
  const f2b = await draf([{ ...b1, qty: "6", sourceLineId: brs }], dariSo);
  const balap = await Promise.allSettled([f2a, f2b].map((f) => post(f.id)));
  cek(
    "dua faktur bersamaan untuk sisa yang sama: satu berhasil",
    `${balap.filter((b) => b.status === "fulfilled").length} ${await status(so2.id)}`,
    "1 DONE",
  );
  const f2 = balap[0].status === "fulfilled" ? f2a : f2b;
  cek("FIFO melintasi lapisan: 2 x 3.000 + 4 x 3.100", (await dok(f2.id)).lines[0].cost, 18400);
  await tx((t) => deleteSalesInvoice(t, ctx, (f2 === f2a ? f2b : f2a).id));
  cek("hapus draf faktur", await prisma.document.count({ where: { branchId: cab.id, type: "SALE" } }), 2);

  console.log("-- 7. batal faktur");
  await batalkan(f2.id);
  cek(
    "pesanan terbuka lagi",
    `${await status(so2.id)} sisa ${(await dok(so2.id)).lines.map((l) => l.qty.sub(l.fulfilledQty))}`,
    "PARTIAL sisa 6",
  );
  await batalkan(f1.id);
  cek(
    "semua dibalik, DP tersedia lagi",
    `${await akunSemua()} | stok ${await stok(A.id)} | DP ${(await salesDepositOf(prisma, so2.id)).balance} | piutang ${await piutang()} | ${await status(so2.id)}`,
    "semua nol | stok 106 | DP 10000 | piutang 0.00 | WAITING",
  );
  cek(
    "uang kembali tercatat",
    (await prisma.payment.findUniqueOrThrow({ where: { number: `${f1.number}-V1` } })).direction,
    "OUT",
  );
  await tolak("batal dua kali", () => batalkan(f1.id), "sudah dibatalkan");

  console.log("-- 8. limit kredit");
  await prisma.itemPrice.updateMany({ where: { itemUnitId: A.unit }, data: { price: "5000" } });
  const t1 = await faktur([{ ...b1, qty: "12" }]); // 60.000
  const t2 = await draf([{ ...b1, qty: "8" }]); // 40.000: tepat di limit
  const t3 = await draf([{ ...b1, qty: "9" }]);
  await tolak("melebihi limit", () => post(t3.id), "limit 100000.00, piutang sekarang 60000.00, faktur ini 45000.00");
  cek(
    "faktur yang ditolak tetap draf dan stok tidak berubah",
    `${(await dok(t3.id)).status} ${await stok(A.id)}`,
    "DRAFT 94",
  );
  await post(t2.id);
  cek("tepat di limit diterima", await piutang(), "100000.00");
  await post(t3.id, "0", tunai("45000"));
  cek("lunas tunai tidak memakai limit", await piutang(), "100000.00");
  const t4 = await draf([{ ...b1, qty: "1" }]);
  const izin = await post(t4.id, "0", null, true);
  cek(
    "izin pemegang hak: tercatat siapa yang mengizinkan",
    `${izin.overLimit} ${(await dok(t4.id)).creditApprovedById === user.id}`,
    "true true",
  );
  cek("faktur di dalam limit tidak mencatat izin", (await dok(t2.id)).creditApprovedById, null);
  await batalkan(t1.id);
  cek("batal mengembalikan limit", await piutang(), "45000.00");
  try {
    await post((await draf([{ ...b1, qty: "20" }])).id);
    cek("kelas galat limit", "tidak ditolak", "");
  } catch (e) {
    cek("kelas galat limit dikenali layar", e instanceof CreditLimitError, true);
  }
  const lolos: string[] = [];
  for (let i = 0; i < 8; i++) {
    // sisa limit 55.000: dua faktur 30.000 tidak boleh dua-duanya lolos
    const dua = [await draf([{ ...b1, qty: "6" }]), await draf([{ itemUnitId: J.unit, qty: "1.5" }])];
    const r = await Promise.allSettled(dua.map((d) => post(d.id)));
    lolos.push(`${r.filter((y) => y.status === "fulfilled").length} ${await piutang()}`);
    for (const [k, d] of dua.entries()) if (r[k].status === "fulfilled") await batalkan(d.id);
  }
  cek(
    "dua faktur bersamaan, item berbeda, 8 kali: selalu satu yang lolos",
    [...new Set(lolos)].join(", "),
    "1 75000.00",
  );
  // limit hari: 45.000 yang masih terutang, 40.000 di antaranya (t2) dibuat berumur 10 hari
  const hari = (maxDebtDays: number) => prisma.customer.update({ where: { id: plg.id }, data: { maxDebtDays } });
  const tanggalT2 = (await dok(t2.id)).date;
  await prisma.document.update({
    where: { id: t2.id },
    data: { date: new Date(tanggalT2.getTime() - 10 * 86_400_000) },
  });
  const lama = async (n: number) => (await oldReceivable(prisma, plg.id, n, cab.timezone)).toFixed(2);
  cek("piutang lewat umur 0, 9, 10 hari", [await lama(0), await lama(9), await lama(10)].join(), "0.00,40000.00,0.00");
  const t5 = await draf([{ ...b1, qty: "1" }]);
  await hari(9);
  await tolak("limit hari terlewati walau limit jumlah cukup", () => post(t5.id), "umurnya lebih dari 9 hari");
  await post((await draf([{ ...b1, qty: "1" }])).id, "0", tunai("5000"));
  cek("limit hari tidak menghalangi penjualan lunas", await piutang(), "45000.00");
  cek("limit hari bisa diizinkan", (await post(t5.id, "0", null, true)).overLimit, true);
  await batalkan(t5.id);
  await hari(10);
  const t6 = await draf([{ ...b1, qty: "1" }]);
  cek("tepat di limit hari diterima", (await post(t6.id)).overLimit, false);
  await batalkan(t6.id);
  await hari(0);
  await prisma.document.update({ where: { id: t2.id }, data: { date: tanggalT2 } });
  const bawaan = {
    setting: { findUnique: async () => ({ value: { dueDaysSale: 21, dueDaysPurchase: 45 } }) },
  } as never;
  cek(
    "jatuh tempo bawaan hanya dipakai bila termin 0",
    [
      await termOf(bawaan, "dueDaysSale", 0),
      await termOf(bawaan, "dueDaysPurchase", 0),
      await termOf(bawaan, "dueDaysSale", 7),
    ].join(),
    "21,45,7",
  );
  const bebas = await faktur([b1], { x: { customerId: plg2.id } });
  cek(
    "limit 0 berarti tanpa limit, seperti di iPOS",
    `${(await piutang(plg2.id)) !== "0.00"} ${(await dok(bebas.id)).creditApprovedById}`,
    "true null",
  );
  await batalkan(bebas.id);
  await tolak(
    "kredit tanpa pelanggan",
    async () => post((await draf([b1], { x: { customerId: null } })).id),
    "harus memakai pelanggan terdaftar",
  );
  const umum = await faktur([b1], { x: { customerId: null } }, "0", tunai("50000"));
  cek("tanpa pelanggan boleh bila lunas", (await dok(umum.id)).status, "POSTED");
  await prisma.accountMapping.createMany({
    data: KUNCI.map((key) => ({ branchId: lain.id, key, accountId: akun[key] })),
  });
  await tolak(
    "piutang di cabang lain ikut dihitung",
    async () => {
      const d = await tx((t) =>
        saveSalesInvoice(t, ctxLain, {
          id: null,
          clientKey: randomUUID(),
          orderId: null,
          dueDate: null,
          input: isi([{ itemUnitId: J.unit, qty: "3" }], { warehouseId: gdLain.id }),
        }),
      );
      await tx((t) => postSalesInvoice(t, ctxLain, { id: d.id, deposit: "0", payment: null, overrideCredit: false }));
    },
    "piutang sekarang 45000.00",
  );

  console.log("-- 9. stok minus, rakitan, jasa, cara bayar");
  await bersihJurnal();
  const sebelum = { A: new D(await stok(A.id)), B: new D(await stok(B.id)) };
  const kr = await draf([
    { itemUnitId: R.unit, qty: "3" },
    { itemUnitId: J.unit, qty: "1" },
  ]);
  await post(
    kr.id,
    "0",
    parseMoneyInput({ method: "CREDIT_CARD", bankId: bank.id, amount: "65000" }, ["CASH", "CREDIT_CARD"]),
  );
  const isiR = await prisma.documentLineComponent.findMany({
    where: { documentLine: { documentId: kr.id } },
    orderBy: { id: "asc" },
  });
  cek("rakitan mengurangi komponen", `${sebelum.A.sub(await stok(A.id))} ${sebelum.B.sub(await stok(B.id))}`, "6 3");
  cek(
    "isi rakitan dan HPP tersimpan",
    `${isiR.map((c) => `${c.qty}:${c.cost}`).join(" ")} = ${(await dok(kr.id)).lines[0].cost}`,
    `6:${isiR[0].cost} 3:21000 = ${isiR[0].cost.add(21000)}`,
  );
  cek(
    "jurnal: kartu kredit, barang, dan jasa terpisah",
    `${await saldo("JUAL_KK")} ${await saldo("ITEM_JUAL")} ${await saldo("ITEM_JASA")} ${new D(await saldo("ITEM_HPP")).add(await saldo("ITEM_PERS"))}`,
    "65000 -45000 -20000 0",
  );
  const sisaB = await stok(B.id);
  const mn = await draf([{ itemUnitId: B.unit, qty: new D(sisaB).add(5).toString() }], { x: { customerId: null } });
  const tot = (await dok(mn.id)).total.toFixed(2);
  const hm = await post(mn.id, "0", tunai(tot));
  cek(
    "stok minus diperbolehkan dan dilaporkan",
    `${await stok(B.id)} ${hm.shortages.map((s) => `${s.code} ${s.qty}`)}`,
    `-5 ${U}-B 5`,
  );
  await batalkan(mn.id);
  cek("batal mengembalikan stok minus", await stok(B.id), sisaB);
  await batalkan(kr.id);
  cek("batal rakitan dan jasa: semua akun nol", await akunSemua(), "semua nol");
  const jasa = await faktur([{ itemUnitId: J.unit, qty: "1" }], {}, "0", transfer("20000"));
  cek(
    "faktur jasa saja tidak menyentuh stok",
    await prisma.stockMovement.count({ where: { refType: "SALE", refNo: jasa.number } }),
    0,
  );
  await batalkan(jasa.id);
  const gratis = await faktur([{ itemUnitId: J.unit, qty: "1", price: "0" }], { c: bos });
  await batalkan(gratis.id);
  cek("faktur gratis bisa diposting dan dibatalkan", (await dok(gratis.id)).status, "VOID");
  const dd = await draf([{ itemUnitId: A.unit, qty: "1" }]);
  await tolak("bayar melebihi tagihan", () => post(dd.id, "0", tunai("5001")), "Paling banyak 5000.00");
  await tolak("potong DP tanpa pesanan", () => post(dd.id, "1"), "dari pesanan");
  await tolak(
    "faktur cabang lain",
    () => tx((t) => postSalesInvoice(t, ctxLain, { id: dd.id, deposit: "0", payment: null, overrideCredit: false })),
    "tidak ditemukan",
  );
  await tolak("jatuh tempo sebelum tanggal faktur", () => draf([b1], { tempo: geser(-1) }), "Jatuh tempo");
  await tolak(
    "potong DP melebihi sisanya",
    async () => post((await draf([{ ...b1, qty: "4", sourceLineId: brs }], dariSo)).id, "10000.01"),
    "Sisa DP pesanan hanya 10000.00",
  );
  await prisma.accountMapping.deleteMany({ where: { branchId: cab.id, key: "ITEM_HPP" } });
  const stA = await stok(A.id);
  await tolak("akun belum diatur: posting batal seluruhnya", () => post(dd.id, "0", tunai("5000")), "ITEM_HPP");
  cek(
    "tidak ada stok, uang, atau status yang tertinggal",
    `${(await stok(A.id)) === stA} ${(await dok(dd.id)).status} ${await prisma.payment.count({ where: { number: `${dd.number}-1` } })}`,
    "true DRAFT 0",
  );
  await prisma.accountMapping.create({ data: { branchId: cab.id, key: "ITEM_HPP", accountId: akun.ITEM_HPP } });
  const benar = [A.id, B.id];
  cek(
    "saldo dan lapisan stok cocok",
    `${JSON.stringify(await verifyBalances(prisma, benar))} ${JSON.stringify(await verifyLayers(prisma, benar))}`,
    "[] []",
  );

  console.log("-- 10. retur faktur");
  await bersihJurnal();
  await limit("100000000");
  const C = await mk("C", "5000");
  const E = await mk("E", "8000");
  const R2 = await mk("R2", "30000", { type: "ASSEMBLY" });
  await prisma.assemblyPart.createMany({
    data: [
      { assemblyId: R2.id, componentId: C.id, qty: "1.3333" },
      { assemblyId: R2.id, componentId: E.id, qty: "2" },
    ],
  });
  await masuk(`${U}-C1`, C.id, "6", "3000");
  await masuk(`${U}-C2`, C.id, "100", "3100");
  await masuk(`${U}-E1`, E.id, "50", "6000");
  type BarisR = { sourceLineId: number; qty: string };
  const isiR2 = (invoiceId: number, lines: BarisR[], clientKey: string = randomUUID()) =>
    parseSalesReturn({ clientKey, invoiceId, lines, note: "rusak" });
  const retur = (invoiceId: number, lines: BarisR[], refund: Uang = null, k?: string, c = ctx) =>
    tx((t) => postSalesReturn(t, c, isiR2(invoiceId, lines, k), refund));
  const batalR = (id: number) => tx((t) => voidSalesReturn(t, ctx, id, "salah retur"));
  const brsDari = async (id: number) => (await dok(id)).lines.map((l) => l.id);
  const sisa = async (id: number) => (await receivableOf(prisma, id)).balance.toFixed(2);

  const g1 = await faktur([{ itemUnitId: C.unit, qty: "10" }], {
    x: { discount: "10", otherCost: "2000", taxMode: "EXCLUDE", taxRate: "11", sales: [orang[0], orang[1]] },
    c: bos,
  });
  const [gl] = await brsDari(g1.id);
  cek("piutang awal", await sisa(g1.id), "51950.00");
  await tolak(
    "retur melebihi jumlah jual",
    () => retur(g1.id, [{ sourceLineId: gl, qty: "11" }]),
    "melebihi sisa yang bisa diretur (10)",
  );
  const r1 = await retur(g1.id, [{ sourceLineId: gl, qty: "4" }]);
  // 4/10 x 45.000 = 18.000 + pajak 1.980
  cek(
    "retur memakai harga asal setelah diskon, memotong piutang",
    `${r1.total} ${r1.offset} ${r1.refund} sisa ${await sisa(g1.id)}`,
    "19980 19980 0 sisa 31970.00",
  );
  const strukR = (await loadReturnReceipt(prisma, { ...ctx.branch, name: "Uji" }, r1.id))!;
  cek(
    "struk retur: angka sama dengan retur",
    [strukR.subtotal, strukR.discount, strukR.tax, strukR.total, strukR.payments[0].label, strukR.change].join(" "),
    "18000.00 0.00 1980.00 19980.00 Memotong piutang 0.00",
  );
  cek("struk retur cabang lain", await loadReturnReceipt(prisma, { ...ctx.branch, id: 0, name: "x" }, r1.id), null);
  const er = await dok(r1.id);
  cek(
    "HPP asal: 4 x 3.000 dari lapisan pertama",
    `${er.lines[0].cost} ${er.lines[0].price} stok ${await stok(C.id)}`,
    "12000 4500 stok 100",
  );
  cek("komisi dikurangi: 1% dari nilai retur, dan 100 x 4", er.sales.map((x) => x.commission).join(" "), "-199.8 -400");
  await tolak("retur kedua melebihi sisa", () => retur(g1.id, [{ sourceLineId: gl, qty: "7" }]), "(6)");
  await tolak("faktur yang punya retur tidak bisa dibatalkan", () => batalkan(g1.id), "sudah punya retur");
  const kr2 = randomUUID();
  const tiga = await Promise.all([1, 2, 3].map(() => retur(g1.id, [{ sourceLineId: gl, qty: "3" }], null, kr2)));
  cek("klik 3 kali: satu retur", `${new Set(tiga.map((x) => x.id)).size} sisa ${await sisa(g1.id)}`, "1 sisa 16985.00");
  const berdua = await Promise.allSettled([1, 2].map(() => retur(g1.id, [{ sourceLineId: gl, qty: "3" }])));
  cek(
    "dua retur bersamaan untuk sisa yang sama: satu berhasil",
    berdua.filter((x) => x.status === "fulfilled").length,
    1,
  );
  // semua barang kembali: tinggal biaya lain 2.000 yang tetap ditagih
  cek(
    "retur habis: hanya biaya lain yang tersisa",
    `${await akunSemua()} stok ${await stok(C.id)}`,
    // komisi 1.519,5 kembali 1.499,5: yang 20 dari biaya lain
    "JUAL_TUNAI -1520, JUAL_KREDIT 2000, JUAL_POT 5000, JUAL_PAJAK -4950, JUAL_BIAYA -2000, JUAL_KOMISI 1520, RJ_TUNAI 1500, RJ_POT -5000, RJ_PAJAK 4950, RJ_KOMISI -1500 stok 106",
  );
  const komisi = await prisma.documentSales.groupBy({
    by: ["salespersonId"],
    where: { document: { OR: [{ id: g1.id }, { sourceId: g1.id }] } },
    _sum: { commission: true },
  });
  cek(
    "komisi bersih: hanya 1% dari biaya lain yang tetap ditagih",
    komisi
      .sort((x, y) => x.salespersonId - y.salespersonId)
      .map((k) => k._sum.commission)
      .join(" "),
    "20 0",
  );

  console.log("-- 11. batal retur");
  const terakhir = (berdua.find((x) => x.status === "fulfilled") as PromiseFulfilledResult<{ id: number }>).value.id;
  await batalR(terakhir);
  cek("batal retur: piutang dan stok kembali", `${await sisa(g1.id)} stok ${await stok(C.id)}`, "16985.00 stok 103");
  const lagi = await retur(g1.id, [{ sourceLineId: gl, qty: "3" }]);
  cek("boleh diretur lagi dengan nilai yang sama", `${lagi.total} ${(await dok(lagi.id)).lines[0].cost}`, "14985 9300");
  await tolak("batal dua kali", () => batalR(terakhir), "sudah dibatalkan");
  for (const x of [lagi.id, tiga[0].id, r1.id]) await batalR(x);
  await batalkan(g1.id);
  cek(
    "semua retur dibatalkan, lalu faktur: kembali nol",
    `${await akunSemua()} stok ${await stok(C.id)}`,
    "semua nol stok 106",
  );
  cek(
    "lapisan cocok",
    `${(await verifyBalances(prisma, [C.id])).length} ${(await verifyLayers(prisma, [C.id])).length}`,
    "0 0",
  );
  const g2 = await faktur([{ itemUnitId: C.unit, qty: "106" }]);
  const rg2 = await retur(g2.id, [{ sourceLineId: (await brsDari(g2.id))[0], qty: "5" }]);
  const g3 = await faktur([{ itemUnitId: C.unit, qty: "2" }]);
  await tolak("barang retur sudah dijual lagi", () => batalR(rg2.id), "sudah terpakai lagi");
  await batalkan(g3.id);
  await batalR(rg2.id);
  const g4 = await faktur([{ itemUnitId: C.unit, qty: "3" }]); // stok kosong: minus 3
  const rg4 = await retur(g4.id, [{ sourceLineId: (await brsDari(g4.id))[0], qty: "1" }]);
  cek("retur penjualan stok minus", `${await stok(C.id)} HPP ${(await dok(rg4.id)).lines[0].cost}`, "-2 HPP 900");
  await tolak("batal retur stok minus", () => batalR(rg4.id), "stok minus");
  await batalkan(g2.id);

  await prisma.salesperson.update({ where: { id: orang[2] }, data: { commissionSystem: "ITEM", commissionRate: "0" } });
  await prisma.salesperson.update({ where: { id: orang[3] }, data: { commissionSystem: "NONE", commissionRate: "0" } });
  // barang murah berkomisi besar: retur mengurangi menurut jumlah barangnya, bukan menurut nilainya
  await prisma.itemUnit.update({ where: { id: C.unit }, data: { salesCommission: "40" } });
  const gk = await faktur(
    [
      { itemUnitId: C.unit, qty: "10", price: "100", discount: "0" },
      { itemUnitId: E.unit, qty: "1", price: "99000", discount: "0" },
    ],
    { c: bos, x: { sales: [orang[0], orang[1], orang[2], orang[3]], commissions: ["9", "9", "9", "1234.5"] } },
  );
  // 1% x 100.000; 100 x 11; per satuan 40 x 10; yang terakhir diketik, ketikan untuk sales lain diabaikan
  const komisiDari = async (id: number) => (await dok(id)).sales.map((x) => x.commission).join(" ");
  cek("empat sistem komisi dalam satu faktur", await komisiDari(gk.id), "1000 1100 400 1234.5");
  await prisma.itemUnit.update({ where: { id: C.unit }, data: { salesCommission: "0" } });
  await prisma.salesperson.update({ where: { id: orang[1] }, data: { commissionAmount: "9999" } });
  const [kc, ke] = await brsDari(gk.id);
  // 1% x 1.000; 100 x 10; 40 x 10; ketikan sebanding nilai 1.000 dari 100.000
  const rk1 = await retur(gk.id, [{ sourceLineId: kc, qty: "10" }]);
  cek("retur barang murah, memakai komisi saat dijual", await komisiDari(rk1.id), "-10 -1000 -400 -12.35");
  const rk2 = await retur(gk.id, [{ sourceLineId: ke, qty: "1" }]);
  cek("retur sisanya: komisi habis", await komisiDari(rk2.id), "-990 -100 0 -1222.15");
  await prisma.salesperson.update({ where: { id: orang[1] }, data: { commissionAmount: "100" } });
  for (const x of [rk2.id, rk1.id]) await batalR(x);
  await batalkan(gk.id);

  console.log("-- 12. uang kembali, HPP per baris, rakitan");
  await bersihJurnal();
  const g5 = await faktur(
    [
      { itemUnitId: E.unit, qty: "2" },
      { itemUnitId: J.unit, qty: "1" },
    ],
    {},
    "0",
    tunai("30000"),
  );
  const l5 = await brsDari(g5.id); // piutang 6.000
  await tolak("uang kembali belum diisi", () => retur(g5.id, [{ sourceLineId: l5[0], qty: "2" }]), "harus 10000.00");
  await tolak(
    "uang kembali salah",
    () => retur(g5.id, [{ sourceLineId: l5[0], qty: "2" }], tunai("9999")),
    "harus 10000.00",
  );
  const r5 = await retur(g5.id, [{ sourceLineId: l5[0], qty: "2" }], tunai("10000"));
  cek(
    "potong piutang dulu, kelebihannya uang kembali",
    `${r5.offset} ${r5.refund} sisa ${await sisa(g5.id)} kas ${await saldo("RJ_TUNAI")}`,
    "6000 10000 sisa 0.00 kas -10000",
  );
  await tolak(
    "tidak ada uang kembali bila masih ada piutang",
    async () => {
      const x = await faktur([{ itemUnitId: E.unit, qty: "1" }]);
      await retur(x.id, [{ sourceLineId: (await brsDari(x.id))[0], qty: "1" }], tunai("1"));
    },
    "tidak ada uang kembali",
  );
  const rj = await retur(g5.id, [{ sourceLineId: l5[1], qty: "1" }], transfer("20000"));
  cek(
    "retur jasa tidak menyentuh stok",
    await prisma.stockMovement.count({ where: { refType: "SALES_RETURN", refNo: rj.number } }),
    0,
  );
  await batalR(rj.id);
  cek("batal retur jasa: uang diterima kembali", await saldo("BANK"), 0);

  await masuk(`${U}-E2`, E.id, "10", "6000");
  const F = await mk("F", "1000");
  await masuk(`${U}-F1`, F.id, "5", "100");
  await masuk(`${U}-F2`, F.id, "5", "200");
  const g6 = await faktur([
    { itemUnitId: F.unit, qty: "5" },
    { itemUnitId: F.unit, qty: "5" },
  ]);
  const l6 = await brsDari(g6.id);
  const r6 = await retur(g6.id, [{ sourceLineId: l6[1], qty: "2" }]);
  cek("item sama di dua baris: HPP milik baris yang diretur (2 x 200)", (await dok(r6.id)).lines[0].cost, 400);

  await masuk(`${U}-C3`, C.id, "50", "3000");
  const s0 = { C: new D(await stok(C.id)), E: new D(await stok(E.id)) };
  const g7 = await faktur([
    { itemUnitId: R2.unit, qty: "3" },
    { itemUnitId: C.unit, qty: "1" },
  ]);
  const l7 = await brsDari(g7.id);
  for (let i = 0; i < 3; i++) await retur(g7.id, [{ sourceLineId: l7[0], qty: "1" }]);
  cek(
    "rakitan diretur satu per satu: komponen kembali tepat",
    `${s0.C.sub(await stok(C.id))} ${s0.E.sub(await stok(E.id))}`,
    "1 0",
  );
  const hppR = async (w: object) =>
    (await prisma.documentLine.aggregate({ where: w, _sum: { cost: true } }))._sum.cost!;
  cek(
    "HPP rakitan yang kembali = HPP yang keluar",
    (await hppR({ sourceLineId: l7[0] }))
      .sub(await hppR({ id: l7[0] }))
      .abs()
      .lte("0.03"),
    true,
  );
  await tolak("rakitan melebihi", () => retur(g7.id, [{ sourceLineId: l7[0], qty: "0.5" }]), "(0)");

  console.log("-- 13. retur nota kasir");
  await bersihJurnal();
  await tx((t) => openShift(t, { branchId: cab.id, userId: user.id, openingCash: new D(0) }));
  const kasir = (itemUnitId: number, qty: string, total: string) =>
    tx((t) =>
      postSale(
        t,
        { branch: ctx.branch, userId: user.id, canDiscount: false },
        parseSale({
          clientKey: randomUUID(),
          lines: [{ itemUnitId, qty, discount: null }],
          customerId: null,
          discount: null,
          warehouseId: gd.id,
          sales: [orang[0]],
          payments: [{ method: "CASH", amount: total }],
          expectedTotal: total,
          note: null,
        }),
      ),
    );
  // promo nominal di kasir: Rp1.500 per satuan yang dijual, tersimpan di baris nota
  const N = await mk("N", "6000");
  await masuk(`${U}-N1`, N.id, "10", "4000");
  const promoKasir = await prisma.promo.create({
    data: {
      name: `${U}-promo-kasir`,
      startDate: new Date(`${geser(-1)}T00:00:00Z`),
      endDate: new Date(`${geser(1)}T00:00:00Z`),
      items: { create: { itemId: N.id, discountAmount: "1500" } },
    },
  });
  const nN = await kasir(N.unit, "2", "9000");
  const [nLine] = (await dok(nN.documentId)).lines;
  cek(
    "kasir: promo nominal tersimpan di baris nota",
    `${nLine.discount} ${nLine.discountPerUnit?.toFixed(2)} ${nLine.price.toFixed(2)} ${nLine.total.toFixed(2)}`,
    "null 1500.00 6000.00 9000.00",
  );
  const struk = await loadReceipt(prisma, { ...ctx.branch, name: "x" }, nN.documentId);
  cek("struk: potongan nominal", struk?.lines[0].discount, "Rp1.500/satuan");
  // teks SQL laporan harus sama dengan diskonBaris, termasuk sen
  const diLaporan = async (v: string | null, discount: string | null = null) => {
    await prisma.documentLine.update({ where: { id: nLine.id }, data: { discountPerUnit: v, discount } });
    const { baris } = await lapor("penjualan", "penjualan-rincian", {
      ...(await konteks([cab.id], hariIni, hariIni)),
      values: { nomor: nN.number },
    });
    return baris.map((b) => b["Diskon (%)"]).join();
  };
  for (const v of ["12.5", "12.05", "2000", "1234567.89", "0.5", "100", "1500"])
    cek(`laporan rinci: nominal ${v}`, await diLaporan(v), diskonBaris({ discount: null, discountPerUnit: new D(v) }));
  cek("laporan rinci: persen tetap", await diLaporan(null, "10+5"), "10+5");
  await diLaporan("1500");
  const rNk = await retur(nN.documentId, [{ sourceLineId: nLine.id, qty: "1" }], tunai("4500"));
  cek("kasir: retur 1 barang promo nominal = 4.500", rNk.total.toFixed(2), "4500.00");
  await prisma.promo.update({ where: { id: promoKasir.id }, data: { active: false } });
  // dibatalkan lagi supaya pemeriksaan "semua nol" di bawah tetap berlaku
  await batalR(rNk.id);
  await tx((t) => voidSale(t, { branch: ctx.branch, userId: user.id }, { id: nN.documentId, reason: "uji promo" }));
  const n1 = await kasir(E.unit, "3", "24000");
  const ln = await brsDari(n1.documentId);
  const rn = await retur(n1.documentId, [{ sourceLineId: ln[0], qty: "1" }], tunai("8000"));
  cek(
    "nota kasir diretur sebagian: uang kembali penuh",
    `${rn.offset} ${rn.refund} HPP ${(await dok(rn.id)).lines[0].cost}`,
    "0 8000 HPP 6000",
  );
  const bn = (id: number) =>
    tx((t) => voidSale(t, { branch: ctx.branch, userId: user.id }, { id, reason: "salah input" }));
  await tolak("nota kasir yang punya retur tidak bisa dibatalkan", () => bn(n1.documentId), "sudah punya retur");
  await batalR(rn.id);
  await bn(n1.documentId);
  cek("retur dibatalkan, nota dibatalkan: semua nol", await akunSemua(), "semua nol");
  await tolak(
    "retur nota yang sudah batal",
    () => retur(n1.documentId, [{ sourceLineId: ln[0], qty: "1" }], tunai("8000")),
    "tidak dibatalkan",
  );
  const menang: string[] = [];
  for (let i = 0; i < 6; i++) {
    const n = await kasir(E.unit, "1", "8000");
    const aksi = [() => retur(n.documentId, [], null), () => bn(n.documentId)];
    const [b0] = await brsDari(n.documentId);
    aksi[0] = () => retur(n.documentId, [{ sourceLineId: b0, qty: "1" }], tunai("8000"));
    const x = await Promise.allSettled((i % 2 ? [...aksi].reverse() : aksi).map((f) => f() as Promise<unknown>));
    menang.push(`${x.filter((y) => y.status === "fulfilled").length}`);
  }
  cek(
    "retur bersamaan dengan pembatalan nota, 6 kali: uang hanya kembali sekali",
    `${[...new Set(menang)]} ${(await saldo("KSR_TUNAI")) === "0" ? "" : ""}${new D(await saldo("KSR_TUNAI")).add(await saldo("RJ_TUNAI"))}`,
    "1 0",
  );

  // jasa tidak punya stok, jadi hanya kunci penjualan asal yang mencegah retur ganda
  const ganda2: string[] = [];
  for (let i = 0; i < 6; i++) {
    const f = await faktur([{ itemUnitId: J.unit, qty: "1" }], {}, "0", tunai("20000"));
    const [b0] = await brsDari(f.id);
    const x = await Promise.allSettled([1, 2].map(() => retur(f.id, [{ sourceLineId: b0, qty: "1" }], tunai("20000"))));
    ganda2.push(`${x.filter((y) => y.status === "fulfilled").length}`);
  }
  cek("dua retur jasa bersamaan, 6 kali: uang kembali sekali", [...new Set(ganda2)], "1");

  console.log("-- 14. penolakan dan akun");
  const g8 = await faktur([{ itemUnitId: E.unit, qty: "2" }]);
  const [l8] = await brsDari(g8.id);
  await tolak(
    "cabang lain",
    () => retur(g8.id, [{ sourceLineId: l8, qty: "1" }], null, undefined, ctxLain),
    "tidak ditemukan",
  );
  await tolak("baris faktur lain", () => retur(g8.id, [{ sourceLineId: l7[0], qty: "1" }]), "Barang tidak ada");
  await tolak(
    "draf tidak bisa diretur",
    async () => {
      const x = await draf([{ itemUnitId: E.unit, qty: "1" }]);
      await retur(x.id, [{ sourceLineId: (await brsDari(x.id))[0], qty: "1" }]);
    },
    "sudah diposting",
  );
  await tolak("jumlah 0", () => isiR2(g8.id, [{ sourceLineId: l8, qty: "0" }]), "lebih dari 0");
  await tolak(
    "baris sama dua kali",
    () =>
      isiR2(g8.id, [
        { sourceLineId: l8, qty: "1" },
        { sourceLineId: l8, qty: "1" },
      ]),
    "lebih dari sekali",
  );
  await prisma.accountMapping.update({
    where: { branchId_key: { branchId: cab.id, key: "RJ_KREDIT" } },
    data: { accountId: akun.BANK },
  });
  await tolak(
    "akun piutang retur berbeda",
    () => retur(g8.id, [{ sourceLineId: l8, qty: "1" }]),
    "harus sama dengan akun piutang",
  );
  cek("penolakan tidak meninggalkan retur", await prisma.document.count({ where: { sourceId: g8.id } }), 0);
  await prisma.accountMapping.update({
    where: { branchId_key: { branchId: cab.id, key: "RJ_KREDIT" } },
    data: { accountId: akun.JUAL_KREDIT },
  });

  console.log("-- 15. acak: retur habis sedikit demi sedikit");
  let benih = 20261219;
  const acak = (n: number) => {
    benih = (benih * 1103515245 + 12345) % 2147483648;
    return Math.floor((benih / 2147483648) * n);
  };
  await masuk(`${U}-E9`, E.id, "2000", "6111.11");
  await masuk(`${U}-F9`, F.id, "2000", "133.33");
  const salah: string[] = [];
  for (let i = 0; i < 25; i++) {
    await bersihJurnal();
    const taxMode = ["NONE", "EXCLUDE", "INCLUDE"][acak(3)];
    const lines = Array.from({ length: 1 + acak(3) }, () => ({
      itemUnitId: [E.unit, F.unit, J.unit][acak(3)],
      qty: `${1 + acak(9)}`,
      price: `${acak(20000)}.${10 + acak(90)}`,
      discount: ["", "3", "10+5"][acak(3)],
    }));
    const f = await faktur(lines, {
      x: { taxMode, taxRate: "11", discount: ["", "2.5", "7+3"][acak(3)], sales: [orang[0], orang[1], orang[2]] },
      c: bos,
    });
    let buang = 0;
    for (let k = 0; k < 40; k++) {
      const sold = await loadSold(prisma, cab.id, f.id);
      const sisaBaris = sold.lines.filter((l) => l.qty.gt(l.returnedQty));
      if (sisaBaris.length === 0) break;
      const pilih = [
        {
          sourceLineId: sisaBaris[0].id,
          qty: D.min(sisaBaris[0].qty.sub(sisaBaris[0].returnedQty), 1 + acak(3)).toString(),
        },
      ];
      const q = quoteSalesReturn(sold, pilih);
      const x = await retur(f.id, pilih, q.refund.isZero() ? null : tunai(q.refund.toFixed(2)));
      if (acak(4) === 0 && buang < 3) {
        buang++;
        await batalR(x.id);
      }
    }
    const d = await dok(f.id);
    const semua = await prisma.document.findMany({
      where: { sourceId: f.id, status: "POSTED" },
      include: { sales: true },
    });
    const jml = (v: Prisma.Decimal[]) => v.reduce((a, b) => a.add(b), new D(0));
    if (!jml(semua.map((x) => x.total)).eq(d.total))
      salah.push(`${i}: nilai retur ${jml(semua.map((x) => x.total))} dari ${d.total}`);
    if (!jml(semua.map((x) => x.tax)).eq(d.tax)) salah.push(`${i}: pajak`);
    if (!jml([...d.sales, ...semua.flatMap((x) => x.sales)].map((x) => x.commission)).isZero())
      salah.push(`${i}: komisi`);
    if ((await sisa(f.id)) !== "0.00") salah.push(`${i}: piutang ${await sisa(f.id)}`);
    const jual = new D(await saldo("ITEM_JUAL"))
      .add(await saldo("ITEM_JASA"))
      .add(await saldo("JUAL_POT"))
      .add(await saldo("RJ_POT"));
    if (jual.abs().gt(1)) salah.push(`${i}: pendapatan bersih ${jual}`);
  }
  cek("25 faktur acak: nilai, pajak, komisi, dan piutang tepat nol", salah.join("; ") || "bersih", "bersih");
  const semuaItem = [A.id, B.id, C.id, E.id, F.id];
  cek(
    "saldo dan lapisan stok cocok",
    `${JSON.stringify(await verifyBalances(prisma, semuaItem))} ${JSON.stringify(await verifyLayers(prisma, semuaItem))}`,
    "[] []",
  );

  console.log("-- promo nominal: pesanan, faktur, retur");
  const promoN = await prisma.promo.create({
    data: {
      name: `${U}-promo`,
      startDate: new Date(`${geser(-1)}T00:00:00Z`),
      endDate: new Date(`${geser(1)}T00:00:00Z`),
      items: { create: { itemId: A.id, discountAmount: "1000" } },
    },
  });
  const soN = await pesan([{ itemUnitId: A.unit, qty: "3" }]);
  const [soLine] = (await dok(soN.id)).lines;
  const teks = (l: { discount: string | null; discountPerUnit: Prisma.Decimal | null; total: Prisma.Decimal }) =>
    `${l.discount} ${l.discountPerUnit?.toFixed(2)} ${l.total.toFixed(2)}`;
  cek("pesanan: potongan nominal tersimpan", teks(soLine), "null 1000.00 12000.00");
  await prisma.promo.update({ where: { id: promoN.id }, data: { active: false } });
  const fN = await faktur([{ itemUnitId: A.unit, qty: "3", sourceLineId: soLine.id }], { so: soN.id });
  const [fLine] = (await dok(fN.id)).lines;
  cek("faktur dari pesanan membawa nominal walau promo sudah selesai", teks(fLine), "null 1000.00 12000.00");
  cek("piutang faktur", await sisa(fN.id), "12000.00");
  const rN = await retur(fN.id, [{ sourceLineId: fLine.id, qty: "1" }]);
  cek("retur 1 dari 3 = 4.000, memotong piutang", `${rN.total.toFixed(2)} ${await sisa(fN.id)}`, "4000.00 8000.00");
  const fBiasa = await faktur([{ itemUnitId: A.unit, qty: "1" }]);
  cek("faktur sesudah promo selesai tanpa potongan", teks((await dok(fBiasa.id)).lines[0]), "null undefined 5000.00");

  console.log("-- ikut iPOS 2026-12-22: akun per faktur, kas pilihan, potongan Rp per satuan");
  const mkAkun = async (k: string, x: { isCashBank?: boolean; isGroup?: boolean } = {}) =>
    (await prisma.account.create({ data: { code: `${U}-${k}`, name: k, type: "ASSET", ...x } })).id;
  const KAS2 = await mkAkun("KAS2", { isCashBank: true });
  const POT2 = await mkAkun("POT2");
  const PAJAK2 = await mkAkun("PAJAK2");
  const BIAYA2 = await mkAkun("BIAYA2");
  const INDUK = await mkAkun("INDUK", { isGroup: true });
  const saldoId = async (id: number) => {
    const r = await prisma.journalLine.aggregate({ _sum: { debit: true, credit: true }, where: { accountId: id } });
    return new D(r._sum.debit ?? 0).sub(r._sum.credit ?? 0).toFixed(0);
  };
  const pilihan = async () =>
    `KAS2 ${await saldoId(KAS2)} POT2 ${await saldoId(POT2)} PAJAK2 ${await saldoId(PAJAK2)} BIAYA2 ${await saldoId(BIAYA2)}`;
  const dua = [{ itemUnitId: A.unit, qty: "2" }];
  await tolak(
    "pesanan dengan akun pilihan",
    () => pesan(dua, { accounts: { taxAccountId: PAJAK2 } }),
    "Pesanan memakai akun",
  );
  await tolak(
    "akun pajak = akun piutang",
    () => draf(dua, { x: { accounts: { taxAccountId: akun.JUAL_KREDIT } } }),
    "akun piutang",
  );
  await tolak("akun induk", () => draf(dua, { x: { accounts: { discountAccountId: INDUK } } }), "akun induk");
  await tolak(
    "akun biaya berupa kas",
    () => draf(dua, { x: { accounts: { otherCostAccountId: KAS2 } } }),
    "kas atau bank",
  );
  await tolak(
    "pembayar biaya bukan kas",
    () => draf(dua, { x: { accounts: { storeCostFromId: BIAYA2 } } }),
    "bukan akun kas",
  );
  const isiAkun = {
    discount: "10",
    otherCost: "1000",
    storeCost: "500",
    taxMode: "EXCLUDE",
    taxRate: "10",
    accounts: { discountAccountId: POT2, taxAccountId: PAJAK2, otherCostAccountId: BIAYA2, storeCostFromId: KAS2 },
  };
  const fa = await draf(dua, { x: isiAkun, c: bos });
  cek("draf baru belum punya pengubah", (await dok(fa.id)).updatedById, null);
  await draf(dua, { x: isiAkun, c: bos, id: fa.id });
  cek("draf diubah: pengubah tercatat", (await dok(fa.id)).updatedById, user.id);
  await bersihJurnal();
  // 10.000 - potongan 1.000 = 9.000 + pajak 900 + biaya 1.000 = 10.900; tunai 10.900 ke KAS2
  await post(
    fa.id,
    "0",
    parseMoneyInput({ method: "CASH", amount: "10900", cashAccountId: KAS2 }, undefined, { cashAccount: true }),
  );
  cek(
    "jurnal memakai akun pilihan",
    `${(await dok(fa.id)).total} | ${await pilihan()} | JUAL_POT ${await saldo("JUAL_POT")} JUAL_PAJAK ${await saldo("JUAL_PAJAK")} JUAL_BIAYA ${await saldo("JUAL_BIAYA")} JUAL_TUNAI ${await saldo("JUAL_TUNAI")}`,
    "10900 | KAS2 10400 POT2 1000 PAJAK2 -900 BIAYA2 -500 | JUAL_POT 0 JUAL_PAJAK 0 JUAL_BIAYA 0 JUAL_TUNAI 0",
  );
  cek(
    "tunai dicatat dengan akun kasnya",
    (await prisma.payment.findFirstOrThrow({ where: { number: `${fa.number}-1` } })).cashAccountId,
    KAS2,
  );
  await batalkan(fa.id);
  cek("batal: akun pilihan kembali nol", await pilihan(), "KAS2 0 POT2 0 PAJAK2 0 BIAYA2 0");
  cek(
    "uang kembali dari akun kas yang sama",
    (await prisma.payment.findFirstOrThrow({ where: { number: `${fa.number}-V1` } })).cashAccountId,
    KAS2,
  );

  const rp = (x: Record<string, unknown>) => [{ itemUnitId: A.unit, qty: "3", ...x }];
  await tolak("potongan Rp tanpa hak", () => draf(rp({ discountPerUnit: "500" })), "tidak punya hak");
  await tolak(
    "potongan persen dan Rp sekaligus",
    () => draf(rp({ discount: "10", discountPerUnit: "500" }), { c: bos }),
    "salah satu",
  );
  await tolak(
    "potongan Rp melebihi harga",
    () => draf(rp({ discountPerUnit: "5000.01" }), { c: bos }),
    "melebihi harga",
  );
  const fr = await draf(rp({ discountPerUnit: "500" }), { c: bos });
  cek("draf potongan Rp: 3 x (5.000 - 500)", (await dok(fr.id)).total.toFixed(2), "13500.00");
  await draf(rp({ discountPerUnit: "500" }), { id: fr.id }); // pengguna tanpa hak boleh menyimpan ulang potongan yang sama
  await post(fr.id);
  cek("faktur potongan Rp", teks((await dok(fr.id)).lines[0]), "null 500.00 13500.00");

  // retur membalik pajak dan potongan nota ke akun pilihan faktur asalnya
  const fk = await draf(dua, {
    x: {
      discount: "10",
      taxMode: "EXCLUDE",
      taxRate: "10",
      accounts: { discountAccountId: POT2, taxAccountId: PAJAK2 },
    },
    c: bos,
  });
  await post(fk.id);
  const rjAwal = `RJ_POT ${await saldo("RJ_POT")} RJ_PAJAK ${await saldo("RJ_PAJAK")}`;
  const rk = await retur(fk.id, [{ sourceLineId: (await dok(fk.id)).lines[0].id, qty: "1" }]);
  cek(
    "retur 1 dari 2: potongan 500 dan pajak 450 kembali ke akun pilihan",
    `${rk.total} | ${await pilihan()} | RJ_POT ${await saldo("RJ_POT")} RJ_PAJAK ${await saldo("RJ_PAJAK")}`,
    `4950 | KAS2 0 POT2 500 PAJAK2 -450 BIAYA2 0 | ${rjAwal}`,
  );

  console.log("-- Ubah faktur dan pesanan terposting = batal + draf baru");
  await tolak("faktur yang punya retur", () => tx((t) => reviseSalesDoc(t, ctx, "SALE", fk.id, "salah")), "retur");
  const fu = await draf(
    [
      { itemUnitId: A.unit, qty: "2", price: "4800" },
      { itemUnitId: B.unit, qty: "1" },
    ],
    {
      x: { discount: "5", taxMode: "EXCLUDE", taxRate: "10", accounts: { taxAccountId: PAJAK2 } },
      c: bos,
    },
  );
  await post(fu.id);
  const fLama = await dok(fu.id);
  // pengguna tanpa hak harga tetap bisa mengubah: harga dan diskon fLama dibawa sebagai isian yang sudah disetujui
  const baru = await tx((t) => reviseSalesDoc(t, ctx, "SALE", fu.id, "salah jumlah"));
  const dBaru = await dok(baru.id);
  const ringkas = (x: typeof fLama) =>
    `${x.total} ${x.discount} ${x.taxAccountId === PAJAK2} ${x.lines.map((l) => `${l.qty}x${l.price}/${l.discount && l.discount !== "0" ? l.discount : "-"}`).join(",")}`;
  cek(
    "faktur lama batal, alasan tercatat",
    `${(await dok(fu.id)).status} ${(await dok(fu.id)).voidReason}`,
    "VOID Batal untuk diubah: salah jumlah",
  );
  cek("draf baru bernomor baru", `${dBaru.status} ${dBaru.number !== fLama.number}`, "DRAFT true");
  cek("isi draf sama", ringkas(dBaru), ringkas(fLama));
  await post(baru.id);
  cek("diposting lagi: total sama", (await dok(baru.id)).total.toFixed(2), fLama.total.toFixed(2));
  await batalkan(baru.id);
  const ou = await pesan([{ itemUnitId: A.unit, qty: "4" }], { discount: "10" }, bos);
  const ouBaru = await tx((t) => reviseSalesDoc(t, ctx, "SALES_ORDER", ou.id, "ganti jumlah"));
  cek(
    "pesanan: lama batal, draf baru sama",
    `${(await dok(ou.id)).status} ${(await dok(ouBaru.id)).status} ${(await dok(ouBaru.id)).total}`,
    `VOID DRAFT ${(await dok(ou.id)).total}`,
  );

  await bersihkan();
  console.log(gagal === 0 ? "\nSEMUA LULUS" : `\n${gagal} GAGAL`);
  process.exitCode = gagal === 0 ? 0 : 1;
}

main()
  .catch(async (e) => {
    console.error(e);
    await bersihkan().catch((x) => console.error("pembersihan gagal", x));
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
