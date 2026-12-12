// Uji layanan pembelian, Modul 6. Memakai cabang uji sendiri (UJI6), dihapus otomatis.
//   npx tsx prisma/test-beli.ts
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { Prisma } from "../src/generated/prisma/client";
import { JournalError } from "../src/lib/journal";
import { localDate } from "../src/lib/opening";
import { prisma } from "../src/lib/prisma";
import { parseDraft, parseMoneyInput, PurchaseError, readVoidReason, type PurchaseCtx } from "../src/lib/purchase";
import { deleteInvoice, payableOf, postInvoice, saveInvoice, voidInvoice } from "../src/lib/purchase-invoice";
import { closeOrder, deleteOrder, depositOf, moveDeposit, orderState, postOrder, saveOrder, voidOrder } from "../src/lib/purchase-order";
import { postStockOut, StockError, verifyBalances, verifyLayers } from "../src/lib/stock";

const D = Prisma.Decimal;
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
    const ok = (e instanceof PurchaseError || e instanceof JournalError || e instanceof StockError) && e.message.includes(potongan);
    if (!ok) gagal++;
    console.log(`${ok ? "OK   " : "GAGAL"} ${nama}: ${e instanceof Error ? e.message : String(e)}`);
  }
}

async function bersihkan() {
  const branch = { code: { startsWith: "UJI6" } };
  const item = { code: { startsWith: "UJI6" } };
  const document = { branch };
  await prisma.depositUsage.deleteMany({ where: { orderDocument: { branch } } });
  await prisma.returnOffset.deleteMany({ where: { returnDocument: { branch } } });
  await prisma.paymentAllocation.deleteMany({ where: { payment: { branch } } });
  await prisma.payment.deleteMany({ where: { branch } });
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
  await prisma.itemUnit.deleteMany({ where: { item } });
  await prisma.item.deleteMany({ where: item });
  await prisma.unit.deleteMany({ where: { name: { startsWith: "UJI6" } } });
  await prisma.supplier.deleteMany({ where: { code: { startsWith: "UJI6" } } });
  await prisma.bank.deleteMany({ where: { name: { startsWith: "UJI6" } } });
  await prisma.accountMapping.deleteMany({ where: { branch } });
  await prisma.account.deleteMany({ where: { code: { startsWith: "UJI6" } } });
  await prisma.numberSequence.deleteMany({ where: { branch } });
  await prisma.warehouse.deleteMany({ where: { branch } });
  await prisma.user.deleteMany({ where: { username: { startsWith: "uji6" } } });
  await prisma.role.deleteMany({ where: { name: { startsWith: "UJI6" } } });
  await prisma.branch.deleteMany({ where: branch });
}

async function main() {
  await bersihkan();
  const cab = await prisma.branch.create({ data: { code: "UJI6", name: "Cabang uji" } });
  const lain = await prisma.branch.create({ data: { code: "UJI6B", name: "Cabang uji lain" } });
  const gd = await prisma.warehouse.create({ data: { code: "UJI6-GD", name: "Gudang uji", branchId: cab.id } });
  const gdLain = await prisma.warehouse.create({ data: { code: "UJI6-GL", name: "Gudang lain", branchId: lain.id } });
  const role = await prisma.role.create({ data: { name: "UJI6", permissions: [] } });
  const user = await prisma.user.create({ data: { username: "uji6a", passwordHash: "-", roleId: role.id } });
  const akun: Record<string, number> = {};
  const KUNCI = ["PO_KAS", "PO_DP", "BELI_TUNAI", "BELI_KREDIT", "BELI_PAJAK", "RB_TUNAI", "ITEM_PERS", "ITEM_HPP", "ITEM_JASA", "ITEM_NONINVENTORY"];
  for (const k of [...KUNCI, "BANK"]) {
    akun[k] = (await prisma.account.create({ data: { code: `UJI6-${k}`, name: k, type: "ASSET" } })).id;
    if (k !== "BANK") await prisma.accountMapping.create({ data: { branchId: cab.id, key: k, accountId: akun[k] } });
  }
  const bank = await prisma.bank.create({ data: { name: "UJI6-bank", debitAccountId: akun.BANK } });
  const bankKosong = await prisma.bank.create({ data: { name: "UJI6-bank2" } });
  const sup = await prisma.supplier.create({ data: { code: "UJI6-S", name: "Supplier uji", creditDays: 30 } });
  const pcs = await prisma.unit.create({ data: { name: "UJI6-pcs" } });
  const dus = await prisma.unit.create({ data: { name: "UJI6-dus" } });
  const mk = async (code: string, type: "GOODS" | "SERVICE" | "ASSEMBLY", x: { useSerial?: boolean; active?: boolean } = {}) => {
    const it = await prisma.item.create({
      data: { code: `UJI6-${code}`, name: code, type, costPrice: "900", ...x, units: { create: [{ unitId: pcs.id, conversion: "1" }, { unitId: dus.id, conversion: "12" }] } },
      include: { units: { orderBy: { conversion: "asc" } } },
    });
    return { id: it.id, unit: it.units[0].id, dus: it.units[1].id };
  };
  const A = await mk("A", "GOODS");
  const B = await mk("B", "GOODS");
  const J = await mk("J", "SERVICE");
  const R = await mk("R", "ASSEMBLY");
  const SN = await mk("SN", "GOODS", { useSerial: true });

  const ctx: PurchaseCtx = { branch: { id: cab.id, code: cab.code, timezone: cab.timezone }, userId: user.id };
  const ctxLain: PurchaseCtx = { branch: { id: lain.id, code: lain.code, timezone: lain.timezone }, userId: user.id };
  const tx = <T,>(fn: (t: Tx) => Promise<T>) => prisma.$transaction(fn, { timeout: 30_000, maxWait: 10_000 });
  const hariIni = localDate(new Date(), cab.timezone);
  const geser = (n: number) => localDate(new Date(Date.now() + n * 86_400_000), cab.timezone);
  type Baris = { itemUnitId: number; qty: string; price: string; discount?: string };
  const isi = (lines: Baris[], x: Record<string, unknown> = {}) => parseDraft({ supplierId: sup.id, warehouseId: gd.id, date: hariIni, lines, discount: "", otherCost: "0", taxMode: "NONE", note: "", ...x });
  const simpan = (lines: Baris[], x: Record<string, unknown> = {}, id: number | null = null, clientKey: string = randomUUID(), c = ctx) => tx((t) => saveOrder(t, c, { id, clientKey, input: isi(lines, x) }));
  const pesan = async (lines: Baris[], x: Record<string, unknown> = {}) => { const d = await simpan(lines, x); await tx((t) => postOrder(t, ctx, d.id)); return d; };
  const dok = (id: number) => prisma.document.findUniqueOrThrow({ where: { id }, include: { lines: { orderBy: { lineNo: "asc" } } } });
  const status = async (id: number) => orderState(await dok(id));
  const saldo = async (k: string) => {
    const r = await prisma.journalLine.aggregate({ _sum: { debit: true, credit: true }, where: { accountId: akun[k] } });
    return new D(r._sum.debit ?? 0).sub(r._sum.credit ?? 0).toFixed(0);
  };
  const tunai = (amount: string) => parseMoneyInput({ method: "CASH", amount });
  const transfer = (amount: string, bankId = bank.id) => parseMoneyInput({ method: "TRANSFER", bankId, amount });
  const dp = (id: number, money: ReturnType<typeof tunai>, seenBalance: string, kind: "PAY" | "RETURN" = "PAY") => tx((t) => moveDeposit(t, ctx, { id, kind, money, seenBalance }));

  // ---- 1. isian dari browser
  const b1 = { itemUnitId: A.unit, qty: "10", price: "1000" };
  await tolak("tanpa supplier", () => isi([b1], { supplierId: null }), "supplier");
  await tolak("tanpa barang", () => isi([]), "Belum ada barang");
  await tolak("jumlah 0", () => isi([{ ...b1, qty: "0" }]), "Baris 1: jumlah");
  await tolak("jumlah berupa angka, bukan teks", () => isi([{ ...b1, qty: 10 as unknown as string }]), "Baris 1: jumlah");
  await tolak("harga negatif", () => isi([{ ...b1, price: "-1" }]), "harga");
  await tolak("diskon salah", () => isi([{ ...b1, discount: "abc" }]), "Baris 1: diskon");
  await tolak("cara pajak asing", () => isi([b1], { taxMode: "PPN" }), "Cara pajak");
  await tolak("pajak 150%", () => isi([b1], { taxMode: "EXCLUDE", taxRate: "150" }), "Tarif pajak");
  await tolak("uang 0", () => tunai("0"), "lebih dari 0");
  await tolak("transfer tanpa bank", () => parseMoneyInput({ method: "TRANSFER", amount: "1" }), "Pilih bank");
  await tolak("alasan kosong", () => readVoidReason("  "), "Alasan");

  // ---- 2. simpan draf
  const kunci = randomUUID();
  const kembar = await Promise.all([1, 2, 3].map(() => simpan([b1], {}, null, kunci)));
  cek("simpan 3 kali bersamaan dengan kunci sama: satu pesanan", new Set(kembar.map((k) => k.id)).size, 1);
  const po = kembar[0];
  await simpan([{ ...b1, discount: "10" }, { itemUnitId: B.dus, qty: "2", price: "24000" }, { itemUnitId: J.unit, qty: "1", price: "5000" }], { discount: "10", otherCost: "1000", taxMode: "EXCLUDE", taxRate: "11" }, po.id);
  const d1 = await dok(po.id);
  // 9.000 + 48.000 + 5.000 = 62.000; diskon 10% = 55.800; pajak 11% = 6.138; biaya 1.000
  cek("ubah draf: nomor tetap, total dihitung server", `${d1.number === po.number} ${d1.lines.length} baris ${d1.subtotal} ${d1.tax} ${d1.total}`, "true 3 baris 62000 6138 62938");
  cek("konversi disalin", d1.lines[1].conversion, "12");
  await tolak("tanggal besok", () => simpan([b1], { date: geser(1) }), "hari ini");
  await tolak("tanggal tidak ada", () => simpan([b1], { date: "2026-02-30" }), "Tanggal tidak valid");
  await tolak("gudang cabang lain", () => simpan([b1], { warehouseId: gdLain.id }), "bukan milik cabang");
  await tolak("rakitan", () => simpan([{ ...b1, itemUnitId: R.unit }]), "rakitan");
  await tolak("barang berseri", () => simpan([{ ...b1, itemUnitId: SN.unit }]), "nomor seri");
  await tolak("cabang lain mengubah", () => simpan([b1], { warehouseId: gdLain.id }, po.id, randomUUID(), ctxLain), "tidak ditemukan");
  await tolak("DP untuk draf", () => dp(po.id, tunai("1000"), "0"), "sudah diposting");
  const buang = await simpan([b1]);
  await tx((t) => deleteOrder(t, ctx, buang.id));
  cek("hapus draf", await prisma.document.count({ where: { id: buang.id } }), 0);

  // ---- 3. posting
  await prisma.item.update({ where: { id: B.id }, data: { active: false } });
  await tolak("posting dengan item yang baru dinonaktifkan", () => tx((t) => postOrder(t, ctx, po.id)), "nonaktif");
  await prisma.item.update({ where: { id: B.id }, data: { active: true } });
  await prisma.itemUnit.update({ where: { id: B.dus }, data: { conversion: "24" } });
  await tolak("posting saat isi dus berubah", () => tx((t) => postOrder(t, ctx, po.id)), "isi satuan berubah");
  await prisma.itemUnit.update({ where: { id: B.dus }, data: { conversion: "12" } });
  await tx((t) => postOrder(t, ctx, po.id));
  cek("status setelah posting", await status(po.id), "WAITING");
  cek("PO tidak mengubah stok dan tidak dijurnal", `${await prisma.stockMovement.count({ where: { itemId: { in: [A.id, B.id] } } })} ${await prisma.journal.count({ where: { branchId: cab.id } })}`, "0 0");
  await tolak("posting dua kali", () => tx((t) => postOrder(t, ctx, po.id)), "sudah diposting");
  await tolak("ubah setelah posting", () => simpan([b1], {}, po.id), "draf");
  await tolak("hapus setelah posting", () => tx((t) => deleteOrder(t, ctx, po.id)), "tidak bisa dihapus");

  // ---- 4. DP
  const p1 = await dp(po.id, tunai("20000"), "0");
  cek("DP pertama", `${p1.number === `${po.number}-DP1`} sisa ${p1.balance}`, "true sisa 20000");
  const ganda = await Promise.allSettled([1, 2].map(() => dp(po.id, transfer("10000"), "20000")));
  cek("klik bayar dua kali: satu yang tercatat", `${ganda.filter((g) => g.status === "fulfilled").length} sisa ${(await depositOf(prisma, po.id)).balance}`, "1 sisa 30000");
  cek("jurnal DP: uang muka, kas, bank", `${await saldo("PO_DP")} ${await saldo("PO_KAS")} ${await saldo("BANK")}`, "30000 -20000 -10000");
  await tolak("DP melebihi total", () => dp(po.id, tunai("32938.01"), "30000"), "Paling banyak 32938.00");
  await tolak("bank tanpa akun", () => dp(po.id, transfer("100", bankKosong.id), "30000"), "belum punya akun");
  await tolak("kembali melebihi sisa", () => dp(po.id, tunai("30000.01"), "30000", "RETURN"), "Sisa DP hanya 30000.00");
  await tolak("cabang lain membayar DP", () => tx((t) => moveDeposit(t, ctxLain, { id: po.id, kind: "PAY", money: tunai("1"), seenBalance: "30000" })), "tidak ditemukan");
  const pay = await prisma.payment.findUniqueOrThrow({ where: { id: p1.paymentId } });
  cek("pembayaran mencatat supplier dan arah", `${pay.supplierId === sup.id} ${pay.direction}`, "true OUT");
  await prisma.accountMapping.delete({ where: { branchId_key: { branchId: cab.id, key: "PO_DP" } } });
  await tolak("akun DP belum diatur", () => dp(po.id, tunai("1"), "30000"), "PO_DP");
  cek("penolakan tidak meninggalkan pembayaran", await prisma.payment.count({ where: { branchId: cab.id } }), 2);
  await prisma.accountMapping.create({ data: { branchId: cab.id, key: "PO_DP", accountId: akun.PO_DP } });

  // ---- 5. tutup dan batal
  await tolak("batal saat masih ada DP", () => tx((t) => voidOrder(t, ctx, po.id, "salah pesan")), "sisa DP 30000.00");
  await tolak("tutup saat masih ada DP", () => tx((t) => closeOrder(t, ctx, po.id, true)), "sisa DP 30000.00");
  await dp(po.id, tunai("20000"), "30000", "RETURN");
  await dp(po.id, transfer("10000"), "10000", "RETURN");
  cek("DP kembali: semua akun nol", `${await saldo("PO_DP")} ${await saldo("PO_KAS")} ${await saldo("BANK")}`, "0 0 0");
  await tx((t) => closeOrder(t, ctx, po.id, true));
  cek("ditutup", await status(po.id), "CLOSED");
  await tolak("DP setelah ditutup", () => dp(po.id, tunai("1"), "0"), "selesai atau ditutup");
  await tolak("tutup dua kali", () => tx((t) => closeOrder(t, ctx, po.id, true)), "menunggu barang");
  await tx((t) => closeOrder(t, ctx, po.id, false));
  cek("dibuka lagi", await status(po.id), "WAITING");
  await tx((t) => voidOrder(t, ctx, po.id, "salah pesan"));
  const batal = await dok(po.id);
  cek("batal mencatat siapa dan alasan", `${batal.status} ${batal.voidedById === user.id} ${batal.voidReason}`, "VOID true salah pesan");
  await tolak("batal dua kali", () => tx((t) => voidOrder(t, ctx, po.id, "lagi")), "sudah dibatalkan");
  await tolak("DP setelah batal", () => dp(po.id, tunai("1"), "0"), "sudah diposting");

  // DP dan pembatalan bersamaan: hanya satu yang menang, uang tidak pernah menggantung di pesanan batal
  const akhir: string[] = [];
  for (let i = 0; i < 10; i++) {
    const x = await pesan([b1]);
    const aksi = [() => dp(x.id, tunai("1000"), "0"), () => tx((t) => voidOrder(t, ctx, x.id, "bersamaan"))];
    const r = await Promise.allSettled((i % 2 ? aksi.reverse() : aksi).map((f) => f()));
    const sisa = (await depositOf(prisma, x.id)).balance;
    akhir.push(`${r.filter((y) => y.status === "fulfilled").length} ${(await dok(x.id)).status} ${sisa}`);
    if (sisa.gt(0)) await dp(x.id, tunai(sisa.toFixed(2)), sisa.toString(), "RETURN");
  }
  const sah = ["1 VOID 0", "1 POSTED 1000"];
  cek("DP bersamaan dengan batal, 10 kali: selalu tepat satu yang berhasil", akhir.filter((a) => !sah.includes(a)).join(", ") || "sah", "sah");
  console.log(`      (DP menang ${akhir.filter((a) => a === sah[1]).length}, batal menang ${akhir.filter((a) => a === sah[0]).length})`);

  // ---- 6. faktur langsung, tanpa pesanan
  type Isi = { x?: Record<string, unknown>; po?: number; id?: number; kunci?: string; tempo?: string };
  const draf = (lines: (Baris & { sourceLineId?: number })[], o: Isi = {}) => tx((t) => saveInvoice(t, ctx, { id: o.id ?? null, clientKey: o.kunci ?? randomUUID(), orderId: o.po ?? null, dueDate: o.tempo ?? null, input: isi(lines, o.x) }));
  const post = (id: number, deposit = "0", payment: ReturnType<typeof tunai> | null = null) => tx((t) => postInvoice(t, ctx, { id, deposit, payment }));
  const faktur = async (lines: (Baris & { sourceLineId?: number })[], o: Isi = {}, deposit = "0", payment: ReturnType<typeof tunai> | null = null) => { const d = await draf(lines, o); await post(d.id, deposit, payment); return d; };
  const batalkan = (id: number) => tx((t) => voidInvoice(t, ctx, id, "salah input"));
  const stok = async (itemId: number) => new D((await prisma.stockBalance.findUnique({ where: { itemId_warehouseId: { itemId, warehouseId: gd.id } } }))?.qty ?? 0).toString();
  const pokok = async (id: number) => (await prisma.item.findUniqueOrThrow({ where: { id } })).costPrice.toString();
  const akunSemua = async () => (await Promise.all([...KUNCI, "BANK"].map(async (k) => `${k} ${await saldo(k)}`))).filter((v) => !v.endsWith(" 0")).join(", ") || "semua nol";
  const nilaiStok = async () => (await prisma.stockLayer.findMany({ where: { item: { code: { startsWith: "UJI6" } } } })).reduce((n, l) => n.add(l.qtyRemaining.mul(l.unitCost)), new D(0)).toFixed(0);
  const keluar = (itemId: number, qty: string, refNo: string) => tx((t) => postStockOut(t, { branch: ctx.branch, refType: "POS_SALE", refNo, date: new Date(), lines: [{ itemId, warehouseId: gd.id, qty }] }));

  const f1 = await draf([{ itemUnitId: A.unit, qty: "10", price: "10000" }], { x: { discount: "10", otherCost: "5000", taxMode: "EXCLUDE", taxRate: "11" } });
  const tempo = (await dok(f1.id)).dueDate!;
  cek("jatuh tempo dari lama kredit supplier (30 hari)", localDate(tempo, cab.timezone), geser(30));
  cek("draf belum mengubah apa pun", `stok ${await stok(A.id)} hutang ${(await payableOf(prisma, f1.id)).balance} ${await akunSemua()}`, "stok 0 hutang 0 semua nol");
  await tolak("bayar melebihi tagihan", () => post(f1.id, "0", tunai("104900.01")), "Paling banyak 104900.00");
  await tolak("DP tanpa pesanan", () => post(f1.id, "1"), "dari pesanan");
  const bersama = await Promise.allSettled([1, 2, 3].map(() => post(f1.id, "0", tunai("4900"))));
  cek("posting 3 kali bersamaan: satu yang berhasil", `${bersama.filter((r) => r.status === "fulfilled").length} stok ${await stok(A.id)}`, "1 stok 10");
  cek("hutang = total dikurangi bayar", (await payableOf(prisma, f1.id)).balance, "100000");
  cek("jurnal faktur", await akunSemua(), "BELI_TUNAI -4900, BELI_KREDIT -100000, BELI_PAJAK 9900, ITEM_PERS 95000");
  cek("harga pokok master mengikuti pembelian", await pokok(A.id), "9500");
  await tolak("hapus faktur terposting", () => tx((t) => deleteInvoice(t, ctx, f1.id)), "tidak bisa dihapus");
  await tolak("cabang lain membatalkan", () => tx((t) => voidInvoice(t, ctxLain, f1.id, "coba")), "tidak ditemukan");
  const bb = await Promise.allSettled([1, 2].map(() => batalkan(f1.id)));
  cek("batal 2 kali bersamaan: satu yang berhasil", bb.filter((r) => r.status === "fulfilled").length, 1);
  cek("batal: stok, akun, dan uang kembali", `stok ${await stok(A.id)} ${await akunSemua()} bayar ${(await payableOf(prisma, f1.id)).paid}`, "stok 0 semua nol bayar 0");

  await tolak("jatuh tempo sebelum faktur", () => draf([b1], { tempo: geser(-1) }), "Jatuh tempo");
  const bonus = await faktur([{ itemUnitId: B.dus, qty: "2", price: "24000" }, { itemUnitId: B.unit, qty: "6", price: "0" }, { itemUnitId: J.unit, qty: "1", price: "5000" }], {}, "0", transfer("53000"));
  cek("dus, bonus, dan jasa: lunas lewat bank", `stok ${await stok(B.id)} hutang ${(await payableOf(prisma, bonus.id)).balance} | ${await akunSemua()}`, "stok 30 hutang 0 | ITEM_PERS 48000, ITEM_HPP 5000, BANK -53000");
  cek("bonus tidak mengubah harga pokok master", await pokok(B.id), "2000");
  await batalkan(bonus.id);
  const jasa = await faktur([{ itemUnitId: J.unit, qty: "1", price: "5000" }]);
  await batalkan(jasa.id);
  cek("faktur jasa saja bisa diposting dan dibatalkan", await akunSemua(), "semua nol");

  // ---- 7. dari pesanan: 10, terima 6 lalu 4, dengan DP
  const po2 = await pesan([{ itemUnitId: A.unit, qty: "10", price: "1000" }]);
  const L = (await dok(po2.id)).lines[0].id;
  await dp(po2.id, tunai("7000"), "0");
  const dari = (qty: string, price = "1000") => [{ itemUnitId: A.unit, qty, price, sourceLineId: L }];
  await tolak("barang di luar pesanan", () => draf([{ itemUnitId: B.unit, qty: "1", price: "1" }], { po: po2.id }), "tidak ada di pesanan");
  await tolak("satuan berbeda", () => draf([{ itemUnitId: A.dus, qty: "1", price: "1", sourceLineId: L }], { po: po2.id }), "satuan berbeda");
  await tolak("melebihi pesanan", () => draf(dari("10.5"), { po: po2.id }), "melebihi sisa pesanan (10)");
  await tolak("melebihi pesanan lewat dua baris", () => draf([...dari("6"), ...dari("5")], { po: po2.id }), "melebihi sisa pesanan (10)");
  const t6 = await draf(dari("6"), { po: po2.id });
  const t5 = await draf(dari("5"), { po: po2.id });
  await tolak("DP melebihi total faktur", () => post(t6.id, "6000.01"), "melebihi total faktur");
  await post(t6.id, "5000");
  cek("terima 6: sebagian", `${await status(po2.id)} stok ${await stok(A.id)}`, "PARTIAL stok 6");
  cek("hutang = total - DP", (await payableOf(prisma, t6.id)).balance, "1000");
  cek("sisa DP", (await depositOf(prisma, po2.id)).balance, "2000");
  await tolak("draf 5 ditolak saat posting, sisa tinggal 4", () => post(t5.id), "melebihi sisa pesanan (4)");
  await tx((t) => deleteInvoice(t, ctx, t5.id));
  const t4 = await draf(dari("4"), { po: po2.id });
  await tolak("DP tidak bisa dipotong dua kali", () => post(t4.id, "2000.01"), "Sisa DP pesanan hanya 2000.00");
  await post(t4.id, "2000");
  cek("terima 4: selesai", `${await status(po2.id)} stok ${await stok(A.id)} hutang ${(await payableOf(prisma, t4.id)).balance} sisa DP ${(await depositOf(prisma, po2.id)).balance}`, "DONE stok 10 hutang 2000 sisa DP 0");
  cek("akun uang muka habis, hutang 3.000", `${await saldo("PO_DP")} ${await saldo("BELI_KREDIT")}`, "0 -3000");
  await tolak("faktur lagi dari pesanan selesai", () => draf(dari("1"), { po: po2.id }), "sudah selesai");
  await tolak("batal pesanan yang sudah diterima", () => tx((t) => voidOrder(t, ctx, po2.id, "coba")), "sudah diterima");
  await batalkan(t4.id);
  cek("batal faktur: pesanan terbuka lagi dan DP tersedia lagi", `${await status(po2.id)} sisa DP ${(await depositOf(prisma, po2.id)).balance} uang muka ${await saldo("PO_DP")}`, "PARTIAL sisa DP 2000 uang muka 2000");

  // ---- 8. dua faktur dari pesanan yang sama diposting bersamaan
  const [k1, k2] = [await draf(dari("3"), { po: po2.id }), await draf(dari("3"), { po: po2.id })];
  const balap = await Promise.allSettled([post(k1.id, "2000"), post(k2.id, "2000")]);
  cek("balapan: jumlah dan DP tidak dobel", `${balap.filter((r) => r.status === "fulfilled").length} diterima ${(await dok(po2.id)).lines[0].fulfilledQty} sisa DP ${(await depositOf(prisma, po2.id)).balance}`, "1 diterima 9 sisa DP 0");

  // ---- 9. stok minus, barang terpakai, dan tanggal mundur
  const lama = await nilaiStok();
  cek("nilai persediaan = akun persediaan", lama, await saldo("ITEM_PERS"));
  await keluar(A.id, "12", "UJI6-J1");
  await prisma.journal.deleteMany({ where: { refNo: "UJI6-J1" } });
  await tolak("batal faktur yang barangnya sudah terjual", () => batalkan(t6.id), "sudah terpakai");
  const hppSebelum = await saldo("ITEM_HPP");
  // 3 buah minus memakai harga pokok master 1.000; pembelian berikutnya 1.500, selisih 1.500 masuk HPP
  const tutup = await faktur([{ itemUnitId: A.unit, qty: "5", price: "1500" }]);
  cek("menutup stok minus: selisih HPP dijurnal", `stok ${await stok(A.id)} HPP +${new D(await saldo("ITEM_HPP")).sub(hppSebelum)}`, "stok 2 HPP +1500");
  await tolak("batal faktur yang menutup stok minus", () => batalkan(tutup.id), "menutup stok minus");
  await tolak("tanggal mundur setelah ada penjualan", () => faktur([b1], { x: { date: geser(-1) } }), "hitung ulang FIFO");
  const mundur = await faktur([{ itemUnitId: B.unit, qty: "4", price: "700" }], { x: { date: geser(-1) } });
  // B sudah pernah masuk lalu dibatalkan hari ini: pembatalan itu tidak boleh menghalangi faktur pengganti bertanggal kemarin
  cek("tanggal mundur setelah pembatalan, tanpa penjualan, boleh", `${localDate((await dok(mundur.id)).date, cab.timezone) === geser(-1)} stok ${await stok(B.id)}`, "true stok 4");
  await prisma.closedPeriod.create({ data: { period: "2020-01" } });
  await tolak("periode ditutup", () => faktur([{ itemUnitId: B.unit, qty: "1", price: "1" }], { x: { date: "2020-01-15" } }), "Periode 2020-01 sudah ditutup");
  await prisma.closedPeriod.delete({ where: { period: "2020-01" } });

  // ---- 10. penolakan di tengah jalan tidak meninggalkan jejak
  const hitung = async () => [await prisma.stockMovement.count({ where: { item: { code: { startsWith: "UJI6" } } } }), await prisma.payment.count({ where: { branchId: cab.id } }), await prisma.journal.count({ where: { branchId: cab.id } }), await pokok(B.id)].join(" ");
  const sebelum = await hitung();
  const gagalan = await draf([{ itemUnitId: B.unit, qty: "1", price: "9999" }]);
  await prisma.accountMapping.delete({ where: { branchId_key: { branchId: cab.id, key: "BELI_KREDIT" } } });
  await tolak("akun hutang belum diatur", () => post(gagalan.id, "0", tunai("1")), "BELI_KREDIT");
  cek("semua dibatalkan bersama", `${await hitung() === sebelum} ${(await dok(gagalan.id)).status}`, "true DRAFT");
  await prisma.accountMapping.create({ data: { branchId: cab.id, key: "BELI_KREDIT", accountId: akun.BELI_KREDIT } });
  const barang = [A.id, B.id];
  cek("saldo dan lapisan stok konsisten", `${(await verifyBalances(prisma, barang)).length} ${(await verifyLayers(prisma, barang)).length}`, "0 0");
  const j = await prisma.journal.findMany({ where: { branchId: cab.id }, include: { lines: true } });
  cek(`${j.length} jurnal semuanya seimbang`, j.filter((x) => !x.lines.reduce((n, l) => n.add(l.debit).sub(l.credit), new D(0)).isZero()).length, 0);
}

main()
  .catch((e) => { gagal++; console.error(e); })
  .finally(async () => {
    await bersihkan().catch((e) => { gagal++; console.error(e); });
    console.log(gagal ? `\n${gagal} GAGAL` : "\nSEMUA LULUS");
    process.exitCode = gagal ? 1 : 0;
    await prisma.$disconnect();
  });
