// Uji layanan pembelian, Modul 6. Memakai cabang uji sendiri (UJI6), dihapus otomatis.
//   npx tsx prisma/test-beli.ts
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { Prisma } from "../src/generated/prisma/client";
import { JournalError } from "../src/lib/journal";
import { localDate } from "../src/lib/opening";
import { prisma } from "../src/lib/prisma";
import { parseDraft, parseMoneyInput, PurchaseError, readVoidReason, type PurchaseCtx } from "../src/lib/purchase";
import { closeOrder, deleteOrder, depositOf, moveDeposit, orderState, postOrder, saveOrder, voidOrder } from "../src/lib/purchase-order";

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
    const ok = (e instanceof PurchaseError || e instanceof JournalError) && e.message.includes(potongan);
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
    akhir.push(`${r.filter((y) => y.status === "fulfilled").length} ${(await dok(x.id)).status} ${(await depositOf(prisma, x.id)).balance}`);
  }
  const sah = ["1 VOID 0", "1 POSTED 1000"];
  cek("DP bersamaan dengan batal, 10 kali: selalu tepat satu yang berhasil", akhir.filter((a) => !sah.includes(a)).join(", ") || "sah", "sah");
  console.log(`      (DP menang ${akhir.filter((a) => a === sah[1]).length}, batal menang ${akhir.filter((a) => a === sah[0]).length})`);
}

main()
  .catch((e) => { gagal++; console.error(e); })
  .finally(async () => {
    await bersihkan().catch((e) => { gagal++; console.error(e); });
    console.log(gagal ? `\n${gagal} GAGAL` : "\nSEMUA LULUS");
    process.exitCode = gagal ? 1 : 0;
    await prisma.$disconnect();
  });
