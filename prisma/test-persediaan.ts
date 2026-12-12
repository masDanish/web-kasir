// Uji layanan persediaan Modul 8. Data uji berawalan "UJI9" dihapus otomatis.   npx tsx prisma/test-persediaan.ts
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { Prisma } from "../src/generated/prisma/client";
import { localDate } from "../src/lib/opening";
import { prisma } from "../src/lib/prisma";
import { parseSale, postSale } from "../src/lib/pos-sale";
import { openShift } from "../src/lib/shift";
import { addOpnameItem, countOpnameLine, createOpname, loadOpnameItems, opnameDiff, postOpname, resetOpnameLine } from "../src/lib/stock-opname";
import { verifyBalances, verifyLayers } from "../src/lib/stock";
import { deleteStockDraft, parseStockDraft, postItemIn, postItemOut, saveStockDraft, voidStockDoc, type FormType, type StockCtx } from "../src/lib/stock-doc";
import { bersihkan, cek, hitung, nilaiStok, saldo, siapkan, stok, tolak, tx } from "./uji-stok-data";

const P = "UJI9S";
type Data = Awaited<ReturnType<typeof siapkan>>;
const hariIni = localDate(new Date(), "Asia/Jakarta");
type Baris = [unit: number, qty: string, cost?: string];
const isian = (type: FormType, warehouseId: number, lines: Baris[], toWarehouseId?: number) =>
  parseStockDraft({ warehouseId, toWarehouseId, date: hariIni, note: "uji", lines: lines.map(([itemUnitId, qty, cost]) => ({ itemUnitId, qty, cost: cost ?? "0" })) }, type);
const simpan = (ctx: StockCtx, type: FormType, warehouseId: number, lines: Baris[], to?: number) =>
  tx((t) => saveStockDraft(t, ctx, type, { id: null, clientKey: randomUUID(), input: isian(type, warehouseId, lines, to) }));

async function ujiMasukKeluar({ A, B, barang }: Data) {
  console.log("\n== Item masuk dan keluar ==");
  const [a, b] = barang;
  const [g1, g2] = A.gudang;
  const { ctx, akun } = A;
  const cab = ctx.branch.id;

  const key = randomUUID();
  const input = isian("ITEM_IN", g1, [[a.dus, "2", "12000"], [b.pcs, "10", "333.33"]]);
  const dobel = await Promise.all([1, 2, 3].map(() => tx((t) => saveStockDraft(t, ctx, "ITEM_IN", { id: null, clientKey: key, input }))));
  cek("simpan 3x dengan kunci sama: satu dokumen", new Set(dobel.map((d) => d.id)).size, 1);
  const m1 = dobel[0];
  cek("draf belum mengubah stok", await stok(a.id, g1), 0);
  const hasil = await Promise.allSettled([1, 2].map(() => tx((t) => postItemIn(t, ctx, m1.id))));
  cek("posting bersamaan: hanya satu berhasil", hasil.filter((h) => h.status === "fulfilled").length, 1);
  cek("2 dus isi 12 menjadi 24", await stok(a.id, g1), 24);
  const lapis = await prisma.stockLayer.findFirstOrThrow({ where: { itemId: a.id, warehouseId: g1 } });
  cek("biaya lapisan per pcs", lapis.unitCost, 1000);
  cek("akun Item masuk", await saldo(cab, akun.IM_HPP), "-27333.30");
  cek("persediaan = nilai stok", await saldo(cab, akun.ITEM_PERS), await nilaiStok(cab));

  const k1 = await simpan(ctx, "ITEM_OUT", g1, [[a.pcs, "5"], [a.dus, "1"]]);
  await tx((t) => postItemOut(t, ctx, k1.id));
  cek("keluar 5 pcs + 1 dus", await stok(a.id, g1), 7);
  cek("akun Item keluar", await saldo(cab, akun.IK_HPP), "17000.00");
  const lebih = await simpan(ctx, "ITEM_OUT", g1, [[a.pcs, "4"], [a.pcs, "4"]]);
  await tolak("dua baris 4+4 melebihi stok 7", () => tx((t) => postItemOut(t, ctx, lebih.id)), "stok di gudang tidak cukup. Tersedia 7, diminta 8");
  await tolak("gudang kosong", async () => { const d = await simpan(ctx, "ITEM_OUT", g2, [[a.pcs, "1"]]); await tx((t) => postItemOut(t, ctx, d.id)); }, "Tersedia 0");
  const rebut = await Promise.all([1, 2].map(() => simpan(ctx, "ITEM_OUT", g1, [[a.pcs, "5"]])));
  const r = await Promise.allSettled(rebut.map((d) => tx((t) => postItemOut(t, ctx, d.id))));
  cek("dua keluar 5 dari stok 7 bersamaan: satu ditolak", r.filter((x) => x.status === "fulfilled").length, 1);
  cek("stok tidak pernah minus", await stok(a.id, g1), 2);

  await tolak("batal item masuk yang sudah terpakai", () => tx((t) => voidStockDoc(t, ctx, "ITEM_IN", m1.id, "uji batal")), "sudah terpakai");
  await tx((t) => voidStockDoc(t, ctx, "ITEM_OUT", k1.id, "uji batal"));
  cek("batal item keluar mengembalikan stok", await stok(a.id, g1), 19);
  await tolak("batal dua kali", () => tx((t) => voidStockDoc(t, ctx, "ITEM_OUT", k1.id, "uji batal")), "sudah dibatalkan");
  const v = await prisma.stockDocument.findUniqueOrThrow({ where: { id: k1.id } });
  cek("jejak pembatalan", `${v.status} ${v.voidedById === ctx.userId} ${v.voidReason}`, "VOID true uji batal");
  const m2 = await simpan(ctx, "ITEM_IN", g2, [[b.dus, "1", "24000"]]);
  await tx((t) => postItemIn(t, ctx, m2.id));
  await tx((t) => voidStockDoc(t, ctx, "ITEM_IN", m2.id, "uji batal"));
  cek("batal item masuk utuh", await stok(b.id, g2), 0);
  cek("persediaan = nilai stok setelah batal", await saldo(cab, akun.ITEM_PERS), await nilaiStok(cab));

  // aturan dan batas cabang
  await tolak("gudang cabang lain", () => simpan(ctx, "ITEM_IN", B.gudang[0], [[a.pcs, "1", "1"]]), "bukan milik cabang ini");
  await tolak("dokumen cabang lain", () => tx((t) => voidStockDoc(t, B.ctx, "ITEM_IN", m1.id, "uji")), "tidak ditemukan");
  await tolak("draf terposting tidak bisa diubah", () => tx((t) => saveStockDraft(t, ctx, "ITEM_IN", { id: m1.id, clientKey: randomUUID(), input })), "sudah diposting");
  await tolak("jumlah 0", () => simpan(ctx, "ITEM_IN", g1, [[a.pcs, "0", "1"]]), "lebih dari 0");
  await tolak("harga minus", () => simpan(ctx, "ITEM_IN", g1, [[a.pcs, "1", "-5"]]), "harga pokok tidak valid");
  await tolak("tanggal besok", async () => tx((t) => saveStockDraft(t, ctx, "ITEM_IN", { id: null, clientKey: randomUUID(), input: { ...input, date: "2099-01-01" } })), "melewati hari ini");
  const jasa = await prisma.item.create({ data: { code: `${P}-J`, name: "Jasa", type: "SERVICE", units: { create: { unitId: (await prisma.itemUnit.findUniqueOrThrow({ where: { id: a.pcs } })).unitId, conversion: "1" } } }, include: { units: true } });
  await tolak("jasa tidak punya stok", () => simpan(ctx, "ITEM_IN", g1, [[jasa.units[0].id, "1", "1"]]), "bukan barang");

  // konversi berubah setelah draf disimpan: posting memakai yang berlaku, dokumen menyimpan salinannya
  const m3 = await simpan(ctx, "ITEM_IN", g2, [[barang[2].dus, "1", "7000"]]);
  await prisma.itemUnit.update({ where: { id: barang[2].dus }, data: { conversion: "10" } });
  await tx((t) => postItemIn(t, ctx, m3.id));
  await prisma.itemUnit.update({ where: { id: barang[2].dus }, data: { conversion: "7" } });
  const l3 = await prisma.stockDocumentLine.findFirstOrThrow({ where: { stockDocumentId: m3.id } });
  cek("konversi disalin saat posting", `${l3.conversion} ${await stok(barang[2].id, g2)}`, "10 10");
  await tx((t) => deleteStockDraft(t, ctx, "ITEM_OUT", lebih.id));
  cek("hapus draf", await prisma.stockDocument.count({ where: { id: lebih.id } }), 0);
}

const jual = (d: Data, itemUnitId: number, qty: number, g = d.A.gudang[0]) =>
  tx((t) => postSale(t, { branch: d.A.ctx.branch, userId: d.A.ctx.userId, canDiscount: false }, parseSale({ clientKey: randomUUID(), warehouseId: g, expectedTotal: String(5000 * qty), payments: [{ method: "CASH", amount: String(5000 * qty) }], lines: [{ itemUnitId, qty: String(qty) }] })));

async function ujiOpname(d: Data) {
  console.log("\n== Opname ==");
  const { A, B, barang } = d;
  const [a, b, c] = barang;
  const [g1] = A.gudang;
  const { ctx, akun } = A;
  const cab = ctx.branch.id;
  await tx((t) => openShift(t, { branchId: cab, userId: ctx.userId, openingCash: new Prisma.Decimal(0) }));
  const isi = await simpan(ctx, "ITEM_IN", g1, [[a.pcs, "1", "1000"], [c.pcs, "5", "2000"]]); // a: 19 + 1 = 20, b: 10, c: 5
  await tx((t) => postItemIn(t, ctx, isi.id));

  const lembar = async (units: number[]) => {
    const o = await tx((t) => createOpname(t, ctx, { clientKey: randomUUID(), warehouseId: g1, note: null }));
    for (const u of units) await tx((t) => addOpnameItem(t, ctx, o.id, u));
    const lines = await prisma.stockDocumentLine.findMany({ where: { stockDocumentId: o.id }, orderBy: { id: "asc" } });
    return { id: o.id, baris: new Map(lines.map((l) => [l.itemId, l.id])) };
  };
  const hitungBarang = (o: { id: number; baris: Map<number, number> }, itemId: number, qty: string) => tx((t) => countOpnameLine(t, ctx, o.id, o.baris.get(itemId)!, qty));

  const o1 = await lembar([a.pcs, b.pcs, c.pcs]);
  await tolak("item yang sama dua kali", () => tx((t) => addOpnameItem(t, ctx, o1.id, a.dus)), "sudah ada di lembar ini");
  await tolak("posting tanpa hitungan", () => tx((t) => postOpname(t, ctx, o1.id)), "Belum ada barang yang dihitung");
  // fisik 18 saat sistem 20, lalu 3 terjual SETELAH dihitung
  const h = await hitungBarang(o1, a.id, "18");
  cek("sistem dan selisih saat dihitung", `${h.systemQty} ${h.diff}`, "20 -2");
  await jual(d, a.pcs, 3);
  // b terjual 2 SEBELUM dihitung: fisik yang dihitung sudah berkurang
  await jual(d, b.pcs, 2);
  const hb = await hitungBarang(o1, b.id, "9");
  cek("b: sistem sudah termasuk penjualan", `${hb.systemQty} ${hb.diff}`, "8 1");
  const sebelum = await saldo(cab, akun.OP_HPP);
  const p = await tx((t) => postOpname(t, ctx, o1.id));
  cek("a: 18 fisik - 3 terjual", await stok(a.id, g1), 15);
  cek("b: lebih 1", await stok(b.id, g1), 9);
  cek("c: tidak dihitung, tidak berubah", await stok(c.id, g1), 5);
  cek("barang yang berubah", p.changed, 2);
  cek("akun selisih opname: kurang 2 x 1000, lebih 1 x 900", `${sebelum} ${await saldo(cab, akun.OP_HPP)}`, "0.00 1100.00");
  const tersimpan = await prisma.stockDocumentLine.findMany({ where: { stockDocumentId: o1.id }, orderBy: { id: "asc" } });
  cek("dokumen menyimpan sistem, fisik, selisih", tersimpan.map((l) => `${l.systemQty}/${l.qty}/${opnameDiff(l)}`).join(" "), "20/18/-2 8/9/1");
  const mutasi = await prisma.stockMovement.findMany({ where: { refType: "OPNAME" , stockLineId: { in: tersimpan.map((l) => l.id) } }, orderBy: { id: "asc" } });
  cek("selisih = mutasi", mutasi.map((m) => m.qty).join(" "), "-2 1");
  cek("persediaan = nilai stok", await saldo(cab, akun.ITEM_PERS), await nilaiStok(cab));

  // dua lembar menghitung barang yang sama
  const [o2, o3] = [await lembar([a.pcs]), await lembar([a.pcs])];
  await hitungBarang(o2, a.id, "14");
  await hitungBarang(o3, a.id, "14");
  const dua = await Promise.allSettled([o2, o3].map((o) => tx((t) => postOpname(t, ctx, o.id))));
  cek("dua opname barang sama: hanya satu masuk", `${dua.filter((x) => x.status === "fulfilled").length} ${await stok(a.id, g1)}`, "1 14");
  const kalah = dua[0].status === "rejected" ? o2 : o3;
  cek("pesan", (dua.find((x) => x.status === "rejected") as PromiseRejectedResult).reason.message.includes("Hitung ulang barang ini"), true);
  await tx((t) => resetOpnameLine(t, ctx, kalah.id, kalah.baris.get(a.id)!));
  await hitungBarang(kalah, a.id, "14");
  const nol = await tx((t) => postOpname(t, ctx, kalah.id));
  cek("hitung ulang: tanpa selisih, tetap bisa diposting", `${nol.changed} ${await stok(a.id, g1)}`, "0 14");
  await tx((t) => voidStockDoc(t, ctx, "OPNAME", kalah.id, "uji batal"));
  cek("batal opname tanpa selisih", (await prisma.stockDocument.findUniqueOrThrow({ where: { id: kalah.id } })).status, "VOID");

  // pembatalan opname
  const menang = kalah === o2 ? o3 : o2;
  await tx((t) => voidStockDoc(t, ctx, "OPNAME", menang.id, "uji batal"));
  cek("batal opname mengembalikan stok", await stok(a.id, g1), 15);
  await tx((t) => voidStockDoc(t, ctx, "OPNAME", o1.id, "uji batal"));
  cek("batal opname lebih dan kurang", `${await stok(a.id, g1)} ${await stok(b.id, g1)}`, "17 8");
  cek("akun selisih kembali nol", await saldo(cab, akun.OP_HPP), "0.00");

  // stok minus: opname menjadi cara memperbaikinya
  await jual(d, c.pcs, 7);
  cek("c minus", await stok(c.id, g1), -2);
  const o4 = await lembar([c.dus]);
  const hc = await hitungBarang(o4, c.id, "1");
  cek("fisik 1 dus isi 7, sistem -2", `${hc.systemQty} ${hc.diff}`, "-2 9");
  await tx((t) => postOpname(t, ctx, o4.id));
  cek("c sesuai fisik", await stok(c.id, g1), 7);
  cek("persediaan = nilai stok (termasuk penyesuaian HPP)", await saldo(cab, akun.ITEM_PERS), new Prisma.Decimal(await nilaiStok(cab)).sub(await selisihHpp(cab)).toFixed(2));

  // penjualan beruntun selama menghitung
  const o5 = await lembar([a.pcs]);
  const awal = Number(await stok(a.id, g1));
  const ramai = [jual(d, a.pcs, 1), jual(d, a.pcs, 1), hitungBarang(o5, a.id, String(awal)), jual(d, a.pcs, 1), jual(d, a.pcs, 1)];
  const hasil = await Promise.allSettled(ramai);
  cek("penjualan saat menghitung tidak ada yang gagal", hasil.filter((x) => x.status === "rejected").map((x) => (x as PromiseRejectedResult).reason.message).join("; "), "");
  const sel = Number((hasil[2] as PromiseFulfilledResult<{ diff: string }>).value.diff);
  await Promise.all([tx((t) => postOpname(t, ctx, o5.id)), jual(d, a.pcs, 1)]);
  cek("stok akhir = awal - 5 terjual + selisih", await stok(a.id, g1), awal - 5 + sel);

  const o6 = await lembar([]);
  const m = await tx((t) => loadOpnameItems(t, ctx, o6.id, null));
  cek("muat barang yang punya stok", `${m.added} ${m.left}`, "3 0");
  cek("muat lagi tidak menggandakan", (await tx((t) => loadOpnameItems(t, ctx, o6.id, null))).added, 0);
  await tolak("cabang lain", () => tx((t) => postOpname(t, B.ctx, o6.id)), "tidak ditemukan");
  await tolak("baris lembar lain", () => tx((t) => countOpnameLine(t, ctx, o6.id, o5.baris.get(a.id)!, "1")), "Baris tidak ditemukan");
}
/** Nilai mutasi tidak memuat penyesuaian HPP stok minus; selisihnya ada di jurnal "_SELISIH". */
async function selisihHpp(branchId: number) {
  const r = await prisma.journalLine.aggregate({ _sum: { debit: true, credit: true }, where: { account: { code: { endsWith: "ITEM_HPP" } }, journal: { branchId, refType: { endsWith: "_SELISIH" } } } });
  return new Prisma.Decimal(r._sum.debit ?? 0).sub(r._sum.credit ?? 0);
}

async function main() {
  const d = await siapkan(P);
  await ujiMasukKeluar(d);
  await ujiOpname(d);
  const ids = d.barang.map((b) => b.id);
  cek("saldo = jumlah mutasi", (await verifyBalances(prisma, ids)).length, 0);
  cek("lapisan = saldo", (await verifyLayers(prisma, ids)).length, 0);
}
main().catch((e) => { hitung.gagal++; console.error(e); }).finally(async () => {
  await bersihkan(P);
  console.log(hitung.gagal ? `\n${hitung.gagal} GAGAL` : "\nSEMUA LULUS");
  process.exitCode = hitung.gagal ? 1 : 0;
  await prisma.$disconnect();
});
