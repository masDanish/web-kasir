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
import { StockError } from "../src/lib/stock";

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
  const KUNCI = ["SO_KAS", "SO_DP"];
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
