// Uji layanan persediaan Modul 8. Data uji berawalan "UJI9" dihapus otomatis.   npx tsx prisma/test-persediaan.ts
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { localDate } from "../src/lib/opening";
import { prisma } from "../src/lib/prisma";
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

async function main() {
  const d = await siapkan(P);
  await ujiMasukKeluar(d);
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
