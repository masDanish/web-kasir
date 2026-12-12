// Uji layanan penjualan back office, Modul 7. Memakai cabang uji sendiri (UJI6J), dihapus otomatis.
//   npx tsx prisma/test-jual.ts
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { Prisma } from "../src/generated/prisma/client";
import { JournalError } from "../src/lib/journal";
import { journalLabel } from "../src/lib/journal-view";
import { localDate } from "../src/lib/opening";
import { orderState } from "../src/lib/orders";
import { PosError } from "../src/lib/pos-pricing";
import { prisma } from "../src/lib/prisma";
import { parseMoneyInput, PurchaseError } from "../src/lib/purchase";
import { parseSalesDraft, type SalesCtx } from "../src/lib/sales";
import { closeSalesOrder, deleteSalesOrder, moveSalesDeposit, postSalesOrder, salesDepositOf, saveSalesOrder, voidSalesOrder } from "../src/lib/sales-order";
import { customerReceivable, CreditLimitError, receivableOf } from "../src/lib/receivable";
import { deleteSalesInvoice, postSalesInvoice, saveSalesInvoice, voidSalesInvoice } from "../src/lib/sales-invoice";
import { postStockIn, StockError, verifyBalances, verifyLayers } from "../src/lib/stock";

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
    const ok = (e instanceof PosError || e instanceof PurchaseError || e instanceof JournalError || e instanceof StockError) && e.message.includes(potongan);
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
  await prisma.documentSales.deleteMany({ where: { document } });
  await prisma.documentLine.deleteMany({ where: { document } });
  await prisma.document.deleteMany({ where: { branch } });
  await prisma.journalLine.deleteMany({ where: { journal: { branch } } });
  await prisma.journal.deleteMany({ where: { branch, reversesId: { not: null } } });
  await prisma.journal.deleteMany({ where: { branch } });
  const refs = await prisma.stockMovement.findMany({ where: { item }, select: { refType: true, refNo: true }, distinct: ["refType", "refNo"] });
  for (const r of refs) await prisma.stockPosting.deleteMany({ where: r });
  await prisma.stockLayerUsage.deleteMany({ where: { movement: { item } } });
  await prisma.stockMovement.deleteMany({ where: { item } });
  await prisma.stockLayer.deleteMany({ where: { item } });
  await prisma.stockBalance.deleteMany({ where: { item } });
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
  const user = await prisma.user.create({ data: { username: `${U.toLowerCase()}a`, passwordHash: "-", roleId: role.id } });
  const akun: Record<string, number> = {};
  const KUNCI = ["SO_KAS", "SO_DP", "JUAL_TUNAI", "JUAL_KREDIT", "JUAL_DEBIT", "JUAL_KK", "JUAL_POT", "JUAL_PAJAK", "JUAL_BIAYA", "ITEM_PERS", "ITEM_HPP", "ITEM_JUAL", "ITEM_JASA"];
  for (const k of [...KUNCI, "BANK"]) {
    akun[k] = (await prisma.account.create({ data: { code: `${U}-${k}`, name: k, type: "ASSET" } })).id;
    if (k !== "BANK") await prisma.accountMapping.create({ data: { branchId: cab.id, key: k, accountId: akun[k] } });
  }
  const bank = await prisma.bank.create({ data: { name: `${U}-bank`, debitAccountId: akun.BANK } });
  const plg = await prisma.customer.create({ data: { code: `${U}-P`, name: "Pelanggan uji" } });
  const plg2 = await prisma.customer.create({ data: { code: `${U}-Q`, name: "Pelanggan dua" } });
  const orang: number[] = [];
  for (const i of [1, 2, 3, 4, 5]) orang.push((await prisma.salesperson.create({ data: { code: `${U}-S${i}`, name: `Sales ${i}`, commissionRate: "1" } })).id);
  const pcs = await prisma.unit.create({ data: { name: `${U}-pcs` } });
  const dus = await prisma.unit.create({ data: { name: `${U}-dus` } });
  const mk = async (code: string, harga: string, x: { useSerial?: boolean; discount?: string; type?: "ASSEMBLY" | "SERVICE" } = {}) => {
    const it = await prisma.item.create({
      data: { code: `${U}-${code}`, name: code, costPrice: "900", ...x, units: { create: [{ unitId: pcs.id, conversion: "1", prices: { create: { price: harga } } }, { unitId: dus.id, conversion: "12" }] } },
      include: { units: { orderBy: { conversion: "asc" } } },
    });
    return { id: it.id, unit: it.units[0].id, dus: it.units[1].id };
  };
  const A = await mk("A", "5000");
  const B = await mk("B", "10000", { discount: "10" });
  const SN = await mk("SN", "1", { useSerial: true });

  const ctx: SalesCtx = { branch: { id: cab.id, code: cab.code, timezone: cab.timezone }, userId: user.id, canPrice: false };
  const bos: SalesCtx = { ...ctx, canPrice: true };
  const ctxLain: SalesCtx = { ...ctx, branch: { id: lain.id, code: lain.code, timezone: lain.timezone } };
  const tx = <T,>(fn: (t: Tx) => Promise<T>) => prisma.$transaction(fn, { timeout: 30_000, maxWait: 10_000 });
  const hariIni = localDate(new Date(), cab.timezone);
  const geser = (n: number) => localDate(new Date(Date.now() + n * 86_400_000), cab.timezone);
  type Baris = { itemUnitId: number; qty: string; price?: string; discount?: string };
  const isi = (lines: Baris[], x: Record<string, unknown> = {}) => parseSalesDraft({ customerId: plg.id, warehouseId: gd.id, date: hariIni, lines, discount: "", otherCost: "0", taxMode: "NONE", note: "", sales: [], ...x });
  const simpan = (lines: Baris[], x: Record<string, unknown> = {}, o: { id?: number; kunci?: string; c?: SalesCtx } = {}) =>
    tx((t) => saveSalesOrder(t, o.c ?? ctx, { id: o.id ?? null, clientKey: o.kunci ?? randomUUID(), input: isi(lines, x) }));
  const posting = (id: number) => tx((t) => postSalesOrder(t, ctx, id));
  const pesan = async (lines: Baris[], x: Record<string, unknown> = {}, c = ctx) => { const d = await simpan(lines, x, { c }); await posting(d.id); return d; };
  const dok = (id: number) => prisma.document.findUniqueOrThrow({ where: { id }, include: { lines: { orderBy: { lineNo: "asc" } }, sales: { orderBy: { position: "asc" } } } });
  const status = async (id: number) => orderState(await dok(id));
  const saldo = async (k: string) => {
    const r = await prisma.journalLine.aggregate({ _sum: { debit: true, credit: true }, where: { accountId: akun[k] } });
    return new D(r._sum.debit ?? 0).sub(r._sum.credit ?? 0).toFixed(0);
  };
  const tunai = (amount: string) => parseMoneyInput({ method: "CASH", amount });
  const transfer = (amount: string) => parseMoneyInput({ method: "TRANSFER", bankId: bank.id, amount });
  const dp = (id: number, money: ReturnType<typeof tunai>, seenBalance: string, kind: "PAY" | "RETURN" = "PAY") => tx((t) => moveSalesDeposit(t, ctx, { id, kind, money, seenBalance }));
  const b1: Baris = { itemUnitId: A.unit, qty: "10" };

  console.log("-- 1. draf pesanan");
  const kunci = randomUUID();
  const kembar = await Promise.all([1, 2, 3].map(() => simpan([b1], {}, { kunci })));
  cek("simpan 3 kali bersamaan dengan kunci sama: satu pesanan", new Set(kembar.map((k) => k.id)).size, 1);
  const so = kembar[0];
  cek("nomor pesanan jual", /^0001\/PJ\/UJI6J\/\d{4}$/.test(so.number), true);
  await simpan([b1, { itemUnitId: B.dus, qty: "2" }], { otherCost: "1000", taxMode: "EXCLUDE", taxRate: "11", sales: [orang[2], orang[0], orang[3], orang[1]] }, { id: so.id });
  const d1 = await dok(so.id);
  // 50.000 + (2 x 120.000 - 10%) 216.000 = 266.000; pajak 29.260; biaya 1.000
  cek("ubah draf: nomor tetap, total dihitung server", `${d1.number === so.number} ${d1.subtotal} ${d1.tax} ${d1.total}`, "true 266000 29260 296260");
  cek("4 sales tersimpan sesuai urutan, komisi belum dihitung", `${d1.sales.map((s) => orang.indexOf(s.salespersonId) + 1).join()} ${d1.sales.map((s) => s.commission).join()}`, "3,1,4,2 0,0,0,0");
  cek("draf: diskon otomatis tidak disimpan sebagai diskon manual", `${d1.lines[1].discount} ${d1.lines[1].priceManual}`, "null false");
  await tolak("5 sales", () => isi([b1], { sales: orang }), "Maksimal 4 sales");
  await tolak("sales yang sama dua kali", () => isi([b1], { sales: [orang[0], orang[0]] }), "lebih dari sekali");
  await tolak("tanpa pelanggan", () => simpan([b1], { customerId: null }), "Pilih pelanggan");
  await tolak("gudang cabang lain", () => simpan([b1], { warehouseId: gdLain.id }), "bukan milik cabang");
  await tolak("tanggal besok", () => simpan([b1], { date: geser(1) }), "hari ini");
  await tolak("barang berseri", () => simpan([{ itemUnitId: SN.unit, qty: "1" }]), "nomor seri");
  await tolak("cabang lain mengubah", () => simpan([b1], { warehouseId: gdLain.id }, { id: so.id, c: ctxLain }), "tidak ditemukan");
  await tolak("kunci milik pengguna lain", () => tx((t) => saveSalesOrder(t, { ...ctx, userId: user.id + 1_000_000 }, { id: null, clientKey: kunci, input: isi([b1]) })), "Kunci dokumen");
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
  cek("pengguna tanpa hak mengubah jumlah, harga khusus tetap", `${k1.lines[0].price} ${k1.lines[0].discount} ${k1.lines[0].priceManual} ${k1.total}`, "4500 5 true 83790");
  await tolak("tanpa hak: harga khusus diturunkan", () => simpan([{ ...b1, price: "4000", discount: "5" }], { discount: "2" }, { id: khusus.id }), "hak mengubah harga");
  await tolak("tanpa hak: harga khusus dipindah ke pelanggan lain", () => simpan([{ ...b1, price: "4500" }], { customerId: plg2.id }, { id: khusus.id }), "hak mengubah harga");
  await posting(khusus.id);
  cek("posting oleh pengguna tanpa hak: harga khusus tetap", `${(await dok(khusus.id)).lines[0].price} ${(await dok(khusus.id)).total}`, "4500 83790");

  console.log("-- 3. posting");
  await prisma.itemPrice.updateMany({ where: { itemUnitId: A.unit }, data: { price: "5500" } });
  await tolak("harga master naik setelah draf disimpan", () => posting(so.id), "total 296260.00 menjadi 301810.00");
  await prisma.itemPrice.updateMany({ where: { itemUnitId: A.unit }, data: { price: "5000" } });
  await prisma.itemUnit.update({ where: { id: B.dus }, data: { conversion: "24" } });
  await tolak("isi dus berubah", () => posting(so.id), "isi satuan berubah");
  await prisma.itemUnit.update({ where: { id: B.dus }, data: { conversion: "12" } });
  await posting(so.id);
  const d2 = await dok(so.id);
  cek("posting mengunci harga dan diskon yang dipakai", d2.lines.map((l) => `${l.price}/${l.discount}/${l.total}`).join(" "), "5000/null/50000 120000/10/216000");
  cek("status", await status(so.id), "WAITING");
  cek("pesanan tidak mengurangi stok dan tidak dijurnal", `${await prisma.stockMovement.count({ where: { itemId: { in: [A.id, B.id] } } })} ${await prisma.journal.count({ where: { branchId: cab.id } })}`, "0 0");
  await tolak("posting dua kali", () => posting(so.id), "sudah diposting");
  await tolak("ubah setelah posting", () => simpan([b1], {}, { id: so.id }), "draf");
  await tolak("hapus setelah posting", () => tx((t) => deleteSalesOrder(t, ctx, so.id)), "tidak bisa dihapus");
  await tolak("cabang lain memposting", () => tx((t) => postSalesOrder(t, ctxLain, so.id)), "tidak ditemukan");

  console.log("-- 4. DP dari pelanggan");
  await tolak("DP untuk draf", async () => { const x = await simpan([b1]); await dp(x.id, tunai("1"), "0"); }, "sudah diposting");
  const p1 = await dp(so.id, tunai("100000"), "0");
  cek("DP pertama", `${p1.number === `${so.number}-DP1`} sisa ${p1.balance}`, "true sisa 100000");
  const ganda = await Promise.allSettled([1, 2].map(() => dp(so.id, transfer("50000"), "100000")));
  cek("klik dua kali: satu yang tercatat", `${ganda.filter((g) => g.status === "fulfilled").length} sisa ${(await salesDepositOf(prisma, so.id)).balance}`, "1 sisa 150000");
  cek("jurnal DP: kas dan bank naik, uang muka di kredit", `${await saldo("SO_KAS")} ${await saldo("BANK")} ${await saldo("SO_DP")}`, "100000 50000 -150000");
  const bayar = await prisma.payment.findUniqueOrThrow({ where: { id: p1.paymentId } });
  cek("pembayaran mencatat pelanggan dan arah masuk", `${bayar.customerId === plg.id} ${bayar.supplierId} ${bayar.direction}`, "true null IN");
  const jur = await prisma.journal.findFirstOrThrow({ where: { refNo: p1.number } });
  cek("nama jurnal", `${journalLabel(jur.refType)} / ${journalLabel("SO_DP_RETURN")}`, "DP pesanan jual / Pengembalian DP pesanan jual");
  await tolak("DP melebihi total", () => dp(so.id, tunai("146260.01"), "150000"), "Paling banyak 146260.00");
  await tolak("kembali melebihi sisa", () => dp(so.id, tunai("150000.01"), "150000", "RETURN"), "Sisa DP hanya 150000.00");
  await tolak("cabang lain menerima DP", () => tx((t) => moveSalesDeposit(t, ctxLain, { id: so.id, kind: "PAY", money: tunai("1"), seenBalance: "150000" })), "tidak ditemukan");
  await prisma.accountMapping.delete({ where: { branchId_key: { branchId: cab.id, key: "SO_DP" } } });
  await tolak("akun DP belum diatur", () => dp(so.id, tunai("1"), "150000"), "SO_DP");
  await prisma.accountMapping.create({ data: { branchId: cab.id, key: "SO_DP", accountId: akun.SO_DP } });
  cek("penolakan tidak meninggalkan pembayaran", await prisma.payment.count({ where: { branchId: cab.id } }), 2);

  console.log("-- 5. tutup dan batal");
  await tolak("tutup saat masih ada DP", () => tx((t) => closeSalesOrder(t, ctx, so.id, true)), "sisa DP 150000.00");
  await tolak("batal saat masih ada DP", () => tx((t) => voidSalesOrder(t, ctx, so.id, "batal pesan")), "sisa DP 150000.00");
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
  cek("batal mencatat siapa dan alasan", `${batal.status} ${batal.voidedById === user.id} ${batal.voidReason}`, "VOID true batal pesan");
  await tolak("batal dua kali", () => tx((t) => voidSalesOrder(t, ctx, so.id, "lagi")), "sudah dibatalkan");

  const akhir: string[] = [];
  for (let i = 0; i < 10; i++) {
    const x = await pesan([b1]);
    const aksi = [() => dp(x.id, tunai("1000"), "0"), () => tx((t) => voidSalesOrder(t, ctx, x.id, "bersamaan"))];
    const r = await Promise.allSettled((i % 2 ? aksi.reverse() : aksi).map((f) => f()));
    akhir.push(`${r.filter((y) => y.status === "fulfilled").length} ${(await dok(x.id)).status} ${(await salesDepositOf(prisma, x.id)).balance}`);
  }
  cek("DP bersamaan dengan batal, 10 kali: selalu tepat satu yang berhasil", akhir.filter((a) => a !== "1 VOID 0" && a !== "1 POSTED 1000").join(", ") || "sah", "sah");

  console.log("-- 6. faktur dari pesanan: kirim sebagian");
  const J = await mk("J", "20000", { type: "SERVICE" });
  const R = await mk("R", "15000", { type: "ASSEMBLY" });
  await prisma.assemblyPart.createMany({ data: [{ assemblyId: R.id, componentId: A.id, qty: "2" }, { assemblyId: R.id, componentId: B.id, qty: "1" }] });
  const masuk = (refNo: string, itemId: number, qty: string, unitCost: string) => tx((t) => postStockIn(t, { branch: ctx.branch, refType: "ITEM_IN", refNo, date: new Date(), lines: [{ itemId, warehouseId: gd.id, qty, unitCost }] }));
  await masuk(`${U}-M1`, A.id, "6", "3000");
  await masuk(`${U}-M2`, A.id, "100", "3100");
  await masuk(`${U}-M3`, B.id, "50", "7000");
  type IsiF = { x?: Record<string, unknown>; so?: number; id?: number; kunci?: string; tempo?: string; c?: SalesCtx };
  type BarisF = Baris & { sourceLineId?: number };
  const draf = (lines: BarisF[], o: IsiF = {}) => tx((t) => saveSalesInvoice(t, o.c ?? ctx, { id: o.id ?? null, clientKey: o.kunci ?? randomUUID(), orderId: o.so ?? null, dueDate: o.tempo ?? null, input: isi(lines, o.x) }));
  type Uang = ReturnType<typeof tunai> | null;
  const post = (id: number, deposit = "0", payment: Uang = null, overrideCredit = false) => tx((t) => postSalesInvoice(t, ctx, { id, deposit, payment, overrideCredit }));
  const faktur = async (lines: BarisF[], o: IsiF = {}, deposit = "0", payment: Uang = null) => { const d = await draf(lines, o); await post(d.id, deposit, payment); return d; };
  const batalkan = (id: number) => tx((t) => voidSalesInvoice(t, ctx, id, "salah input"));
  const stok = async (itemId: number) => new D((await prisma.stockBalance.findUnique({ where: { itemId_warehouseId: { itemId, warehouseId: gd.id } } }))?.qty ?? 0).toString();
  const akunSemua = async () => (await Promise.all([...KUNCI, "BANK"].map(async (k) => `${k} ${await saldo(k)}`))).filter((v) => !v.endsWith(" 0")).join(", ") || "semua nol";
  const limit = (creditLimit: string, id = plg.id) => prisma.customer.update({ where: { id }, data: { creditLimit, creditDays: 14 } });
  const piutang = async (id = plg.id) => (await customerReceivable(prisma, id)).toFixed(2);
  const bersihJurnal = async () => { await prisma.journalLine.deleteMany({ where: { journal: { branchId: cab.id } } }); await prisma.journal.deleteMany({ where: { branchId: cab.id, reversesId: { not: null } } }); await prisma.journal.deleteMany({ where: { branchId: cab.id } }); };
  await limit("100000");
  await prisma.salesperson.update({ where: { id: orang[1] }, data: { commissionRate: "2" } });

  const so2 = await pesan([b1], { discount: "10", taxMode: "EXCLUDE", taxRate: "11", sales: [orang[0], orang[1]] }, bos);
  const brs = (await dok(so2.id)).lines[0].id;
  await dp(so2.id, tunai("10000"), "0");
  await bersihJurnal();
  // harga master naik dan promo tidak boleh mengubah harga pesanan
  await prisma.itemPrice.updateMany({ where: { itemUnitId: A.unit }, data: { price: "9999" } });
  const dariSo = { so: so2.id, x: { discount: "10", taxMode: "EXCLUDE", taxRate: "11", otherCost: "2000", sales: [orang[0], orang[1]] } };
  const f1 = await draf([{ ...b1, qty: "4", sourceLineId: brs }], dariSo);
  const e1 = await dok(f1.id);
  // 4 x 5.000 = 20.000 - 10% = 18.000; pajak 1.980; biaya 2.000
  cek("faktur dari pesanan memakai harga pesanan, tanpa hak harga", `${/\/JL\//.test(f1.number)} ${e1.lines[0].price} ${e1.total}`, "true 5000 21980");
  cek("jatuh tempo dari termin 14 hari", localDate(e1.dueDate!, cab.timezone), geser(14));
  cek("draf faktur belum mengubah pesanan", (await dok(so2.id)).lines[0].fulfilledQty, 0);
  const h1 = await post(f1.id, "10000", transfer("5000"));
  cek("piutang = total - DP - bayar", `${h1.debt} ${(await receivableOf(prisma, f1.id)).balance} ${await piutang()}`, "6980 6980 6980.00");
  cek("pesanan 10 kirim 4: sisa 6", `${await status(so2.id)} sisa ${(await dok(so2.id)).lines.map((l) => l.qty.sub(l.fulfilledQty))}`, "PARTIAL sisa 6");
  cek("jurnal faktur lengkap", await akunSemua(), "SO_DP 10000, JUAL_KREDIT 6980, JUAL_POT 2000, JUAL_PAJAK -1980, JUAL_BIAYA -2000, ITEM_PERS -12000, ITEM_HPP 12000, ITEM_JUAL -20000, JUAL_DEBIT 0, BANK 5000".replace("JUAL_DEBIT 0, ", ""));
  cek("HPP FIFO di baris dan stok berkurang", `${(await dok(f1.id)).lines[0].cost} ${await stok(A.id)}`, "12000 102");
  cek("komisi: 18.000 dibagi dua, 1% dan 2%", (await dok(f1.id)).sales.map((s) => s.commission).join(" "), "90 180");
  await tolak("posting dua kali", () => post(f1.id), "sudah diposting");
  await tolak("kirim melebihi sisa", () => draf([{ ...b1, qty: "7", sourceLineId: brs }], dariSo), "melebihi sisa pesanan (6)");
  await tolak("dua baris bersama-sama melebihi sisa", () => draf([{ ...b1, qty: "4", sourceLineId: brs }, { ...b1, qty: "3", sourceLineId: brs }], dariSo), "melebihi sisa");
  await tolak("barang di luar pesanan", () => draf([{ itemUnitId: B.unit, qty: "1", sourceLineId: brs }], dariSo), "berbeda dengan pesanan");
  await tolak("pelanggan lain", () => draf([{ ...b1, qty: "1", sourceLineId: brs }], { ...dariSo, x: { ...dariSo.x, customerId: plg2.id } }), "Pelanggan faktur harus sama");
  await tolak("batal pesanan yang sudah dikirim", () => tx((t) => voidSalesOrder(t, ctx, so2.id, "coba")), "sudah dikirim");
  const f2a = await draf([{ ...b1, qty: "6", sourceLineId: brs }], dariSo);
  const f2b = await draf([{ ...b1, qty: "6", sourceLineId: brs }], dariSo);
  const balap = await Promise.allSettled([f2a, f2b].map((f) => post(f.id)));
  cek("dua faktur bersamaan untuk sisa yang sama: satu berhasil", `${balap.filter((b) => b.status === "fulfilled").length} ${await status(so2.id)}`, "1 DONE");
  const f2 = balap[0].status === "fulfilled" ? f2a : f2b;
  cek("FIFO melintasi lapisan: 2 x 3.000 + 4 x 3.100", (await dok(f2.id)).lines[0].cost, 18400);
  await tx((t) => deleteSalesInvoice(t, ctx, (f2 === f2a ? f2b : f2a).id));
  cek("hapus draf faktur", await prisma.document.count({ where: { branchId: cab.id, type: "SALE" } }), 2);

  console.log("-- 7. batal faktur");
  await batalkan(f2.id);
  cek("pesanan terbuka lagi", `${await status(so2.id)} sisa ${(await dok(so2.id)).lines.map((l) => l.qty.sub(l.fulfilledQty))}`, "PARTIAL sisa 6");
  await batalkan(f1.id);
  cek("semua dibalik, DP tersedia lagi", `${await akunSemua()} | stok ${await stok(A.id)} | DP ${(await salesDepositOf(prisma, so2.id)).balance} | piutang ${await piutang()} | ${await status(so2.id)}`, "semua nol | stok 106 | DP 10000 | piutang 0.00 | WAITING");
  cek("uang kembali tercatat", (await prisma.payment.findUniqueOrThrow({ where: { number: `${f1.number}-V1` } })).direction, "OUT");
  await tolak("batal dua kali", () => batalkan(f1.id), "sudah dibatalkan");

  console.log("-- 8. limit kredit");
  await prisma.itemPrice.updateMany({ where: { itemUnitId: A.unit }, data: { price: "5000" } });
  const t1 = await faktur([{ ...b1, qty: "12" }]); // 60.000
  const t2 = await draf([{ ...b1, qty: "8" }]); // 40.000: tepat di limit
  const t3 = await draf([{ ...b1, qty: "9" }]);
  await tolak("melebihi limit", () => post(t3.id), "limit 100000.00, piutang sekarang 60000.00, faktur ini 45000.00");
  cek("faktur yang ditolak tetap draf dan stok tidak berubah", `${(await dok(t3.id)).status} ${await stok(A.id)}`, "DRAFT 94");
  await post(t2.id);
  cek("tepat di limit diterima", await piutang(), "100000.00");
  await post(t3.id, "0", tunai("45000"));
  cek("lunas tunai tidak memakai limit", await piutang(), "100000.00");
  const t4 = await draf([{ ...b1, qty: "1" }]);
  const izin = await post(t4.id, "0", null, true);
  cek("izin pemegang hak: tercatat siapa yang mengizinkan", `${izin.overLimit} ${(await dok(t4.id)).creditApprovedById === user.id}`, "true true");
  cek("faktur di dalam limit tidak mencatat izin", (await dok(t2.id)).creditApprovedById, null);
  await batalkan(t1.id);
  cek("batal mengembalikan limit", await piutang(), "45000.00");
  try { await post((await draf([{ ...b1, qty: "20" }])).id); cek("kelas galat limit", "tidak ditolak", ""); } catch (e) { cek("kelas galat limit dikenali layar", e instanceof CreditLimitError, true); }
  const lolos: string[] = [];
  for (let i = 0; i < 8; i++) { // sisa limit 55.000: dua faktur 30.000 tidak boleh dua-duanya lolos
    const dua = [await draf([{ ...b1, qty: "6" }]), await draf([{ itemUnitId: J.unit, qty: "1.5" }])];
    const r = await Promise.allSettled(dua.map((d) => post(d.id)));
    lolos.push(`${r.filter((y) => y.status === "fulfilled").length} ${await piutang()}`);
    for (const [k, d] of dua.entries()) if (r[k].status === "fulfilled") await batalkan(d.id);
  }
  cek("dua faktur bersamaan, item berbeda, 8 kali: selalu satu yang lolos", [...new Set(lolos)].join(", "), "1 75000.00");
  await tolak("limit 0", async () => post((await draf([b1], { x: { customerId: plg2.id } })).id), "tidak punya limit kredit");
  await tolak("kredit tanpa pelanggan", async () => post((await draf([b1], { x: { customerId: null } })).id), "harus memakai pelanggan terdaftar");
  const umum = await faktur([b1], { x: { customerId: null } }, "0", tunai("50000"));
  cek("tanpa pelanggan boleh bila lunas", (await dok(umum.id)).status, "POSTED");
  await prisma.accountMapping.createMany({ data: KUNCI.map((key) => ({ branchId: lain.id, key, accountId: akun[key] })) });
  await tolak("piutang di cabang lain ikut dihitung", async () => {
    const d = await tx((t) => saveSalesInvoice(t, ctxLain, { id: null, clientKey: randomUUID(), orderId: null, dueDate: null, input: isi([{ itemUnitId: J.unit, qty: "3" }], { warehouseId: gdLain.id }) }));
    await tx((t) => postSalesInvoice(t, ctxLain, { id: d.id, deposit: "0", payment: null, overrideCredit: false }));
  }, "piutang sekarang 45000.00");

  console.log("-- 9. stok minus, rakitan, jasa, cara bayar");
  await bersihJurnal();
  const sebelum = { A: new D(await stok(A.id)), B: new D(await stok(B.id)) };
  const kr = await draf([{ itemUnitId: R.unit, qty: "3" }, { itemUnitId: J.unit, qty: "1" }]);
  await post(kr.id, "0", parseMoneyInput({ method: "CREDIT_CARD", bankId: bank.id, amount: "65000" }, ["CASH", "CREDIT_CARD"]));
  const isiR = await prisma.documentLineComponent.findMany({ where: { documentLine: { documentId: kr.id } }, orderBy: { id: "asc" } });
  cek("rakitan mengurangi komponen", `${sebelum.A.sub(await stok(A.id))} ${sebelum.B.sub(await stok(B.id))}`, "6 3");
  cek("isi rakitan dan HPP tersimpan", `${isiR.map((c) => `${c.qty}:${c.cost}`).join(" ")} = ${(await dok(kr.id)).lines[0].cost}`, `6:${isiR[0].cost} 3:21000 = ${isiR[0].cost.add(21000)}`);
  cek("jurnal: kartu kredit, barang, dan jasa terpisah", `${await saldo("JUAL_KK")} ${await saldo("ITEM_JUAL")} ${await saldo("ITEM_JASA")} ${new D(await saldo("ITEM_HPP")).add(await saldo("ITEM_PERS"))}`, "65000 -45000 -20000 0");
  const sisaB = await stok(B.id);
  const mn = await draf([{ itemUnitId: B.unit, qty: new D(sisaB).add(5).toString() }], { x: { customerId: null } });
  const tot = (await dok(mn.id)).total.toFixed(2);
  const hm = await post(mn.id, "0", tunai(tot));
  cek("stok minus diperbolehkan dan dilaporkan", `${await stok(B.id)} ${hm.shortages.map((s) => `${s.code} ${s.qty}`)}`, `-5 ${U}-B 5`);
  await batalkan(mn.id);
  cek("batal mengembalikan stok minus", await stok(B.id), sisaB);
  await batalkan(kr.id);
  cek("batal rakitan dan jasa: semua akun nol", await akunSemua(), "semua nol");
  const jasa = await faktur([{ itemUnitId: J.unit, qty: "1" }], {}, "0", transfer("20000"));
  cek("faktur jasa saja tidak menyentuh stok", await prisma.stockMovement.count({ where: { refType: "SALE", refNo: jasa.number } }), 0);
  await batalkan(jasa.id);
  const gratis = await faktur([{ itemUnitId: J.unit, qty: "1", price: "0" }], { c: bos });
  await batalkan(gratis.id);
  cek("faktur gratis bisa diposting dan dibatalkan", (await dok(gratis.id)).status, "VOID");
  const dd = await draf([{ itemUnitId: A.unit, qty: "1" }]);
  await tolak("bayar melebihi tagihan", () => post(dd.id, "0", tunai("5001")), "Paling banyak 5000.00");
  await tolak("potong DP tanpa pesanan", () => post(dd.id, "1"), "dari pesanan");
  await tolak("faktur cabang lain", () => tx((t) => postSalesInvoice(t, ctxLain, { id: dd.id, deposit: "0", payment: null, overrideCredit: false })), "tidak ditemukan");
  await tolak("jatuh tempo sebelum tanggal faktur", () => draf([b1], { tempo: geser(-1) }), "Jatuh tempo");
  await tolak("potong DP melebihi sisanya", async () => post((await draf([{ ...b1, qty: "4", sourceLineId: brs }], dariSo)).id, "10000.01"), "Sisa DP pesanan hanya 10000.00");
  await prisma.accountMapping.deleteMany({ where: { branchId: cab.id, key: "ITEM_HPP" } });
  const stA = await stok(A.id);
  await tolak("akun belum diatur: posting batal seluruhnya", () => post(dd.id, "0", tunai("5000")), "ITEM_HPP");
  cek("tidak ada stok, uang, atau status yang tertinggal", `${(await stok(A.id)) === stA} ${(await dok(dd.id)).status} ${await prisma.payment.count({ where: { number: `${dd.number}-1` } })}`, "true DRAFT 0");
  await prisma.accountMapping.create({ data: { branchId: cab.id, key: "ITEM_HPP", accountId: akun.ITEM_HPP } });
  const benar = [A.id, B.id];
  cek("saldo dan lapisan stok cocok", `${JSON.stringify(await verifyBalances(prisma, benar))} ${JSON.stringify(await verifyLayers(prisma, benar))}`, "[] []");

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
