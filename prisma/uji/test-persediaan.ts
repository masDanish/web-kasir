// Uji layanan persediaan Modul 8. Data uji berawalan "UJI9" dihapus otomatis.   npx tsx prisma/uji/test-persediaan.ts
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { Prisma } from "../../src/generated/prisma/client";
import { localDate } from "../../src/lib/core/dates";
import { prisma } from "../../src/lib/core/prisma";
import { parseSale, postSale } from "../../src/lib/pos/pos-sale";
import { openShift } from "../../src/lib/pos/shift";
import {
  countLowStock,
  listLowStock,
  listMutation,
  totalMutation,
  type StockFilter,
} from "../../src/lib/stock/stock-report";
import {
  addOpnameItem,
  countOpnameLine,
  createOpname,
  loadOpnameItems,
  opnameDiff,
  postOpname,
  quickOpname,
  resetOpnameLine,
} from "../../src/lib/stock/stock-opname";
import { verifyBalances, verifyLayers } from "../../src/lib/stock/stock";
import {
  deleteStockDraft,
  parseStockDraft,
  postItemIn,
  postItemOut,
  saveStockDraft,
  voidStockDoc,
  type FormType,
  type StockCtx,
} from "../../src/lib/stock/stock-doc";
import { postTransfer, receiveTransfer, rejectTransfer, voidTransfer } from "../../src/lib/stock/stock-send";
import { reviseStockDoc } from "../../src/lib/stock/stock-revise";
import { clearOpening, postOpening } from "../../src/lib/stock/stock-opening";
import { bersihkan, cek, hitung, nilaiStok, saldo, siapkan, stok, tolak, tx } from "./uji-stok-data";

const P = "UJI9S";
type Data = Awaited<ReturnType<typeof siapkan>>;
const hariIni = localDate(new Date(), "Asia/Jakarta");
type Baris = [unit: number, qty: string, cost?: string];
const isian = (type: FormType, warehouseId: number, lines: Baris[], toWarehouseId?: number) =>
  parseStockDraft(
    {
      warehouseId,
      toWarehouseId,
      date: hariIni,
      note: "uji",
      lines: lines.map(([itemUnitId, qty, cost]) => ({ itemUnitId, qty, cost: cost ?? "0" })),
    },
    type,
  );
const simpan = (ctx: StockCtx, type: FormType, warehouseId: number, lines: Baris[], to?: number) =>
  tx((t) =>
    saveStockDraft(t, ctx, type, { id: null, clientKey: randomUUID(), input: isian(type, warehouseId, lines, to) }),
  );

async function ujiMasukKeluar({ A, B, barang }: Data) {
  console.log("\n== Item masuk dan keluar ==");
  const [a, b] = barang;
  const [g1, g2] = A.gudang;
  const { ctx, akun } = A;
  const cab = ctx.branch.id;

  const key = randomUUID();
  const input = isian("ITEM_IN", g1, [
    [a.dus, "2", "12000"],
    [b.pcs, "10", "333.33"],
  ]);
  const dobel = await Promise.all(
    [1, 2, 3].map(() => tx((t) => saveStockDraft(t, ctx, "ITEM_IN", { id: null, clientKey: key, input }))),
  );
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

  const k1 = await simpan(ctx, "ITEM_OUT", g1, [
    [a.pcs, "5"],
    [a.dus, "1"],
  ]);
  await tx((t) => postItemOut(t, ctx, k1.id));
  cek("keluar 5 pcs + 1 dus", await stok(a.id, g1), 7);
  cek("akun Item keluar", await saldo(cab, akun.IK_HPP), "17000.00");
  const lebih = await simpan(ctx, "ITEM_OUT", g1, [
    [a.pcs, "4"],
    [a.pcs, "4"],
  ]);
  await tolak(
    "dua baris 4+4 melebihi stok 7",
    () => tx((t) => postItemOut(t, ctx, lebih.id)),
    "stok di gudang tidak cukup. Tersedia 7, diminta 8",
  );
  await tolak(
    "gudang kosong",
    async () => {
      const d = await simpan(ctx, "ITEM_OUT", g2, [[a.pcs, "1"]]);
      await tx((t) => postItemOut(t, ctx, d.id));
    },
    "Tersedia 0",
  );
  const rebut = await Promise.all([1, 2].map(() => simpan(ctx, "ITEM_OUT", g1, [[a.pcs, "5"]])));
  const r = await Promise.allSettled(rebut.map((d) => tx((t) => postItemOut(t, ctx, d.id))));
  cek("dua keluar 5 dari stok 7 bersamaan: satu ditolak", r.filter((x) => x.status === "fulfilled").length, 1);
  cek("stok tidak pernah minus", await stok(a.id, g1), 2);

  await tolak(
    "batal item masuk yang sudah terpakai",
    () => tx((t) => voidStockDoc(t, ctx, "ITEM_IN", m1.id, "uji batal")),
    "sudah terpakai",
  );
  await tx((t) => voidStockDoc(t, ctx, "ITEM_OUT", k1.id, "uji batal"));
  cek("batal item keluar mengembalikan stok", await stok(a.id, g1), 19);
  await tolak(
    "batal dua kali",
    () => tx((t) => voidStockDoc(t, ctx, "ITEM_OUT", k1.id, "uji batal")),
    "sudah dibatalkan",
  );
  const v = await prisma.stockDocument.findUniqueOrThrow({ where: { id: k1.id } });
  cek("jejak pembatalan", `${v.status} ${v.voidedById === ctx.userId} ${v.voidReason}`, "VOID true uji batal");
  const m2 = await simpan(ctx, "ITEM_IN", g2, [[b.dus, "1", "24000"]]);
  await tx((t) => postItemIn(t, ctx, m2.id));
  await tx((t) => voidStockDoc(t, ctx, "ITEM_IN", m2.id, "uji batal"));
  cek("batal item masuk utuh", await stok(b.id, g2), 0);
  cek("persediaan = nilai stok setelah batal", await saldo(cab, akun.ITEM_PERS), await nilaiStok(cab));

  // User Ubah seperti iPOS: draf baru belum punya pengubah, menyimpan ulang mencatatnya
  const ub = await simpan(ctx, "ITEM_IN", g1, [[a.pcs, "1", "100"]]);
  const sebelumUbah = (await prisma.stockDocument.findUniqueOrThrow({ where: { id: ub.id } })).updatedById;
  await tx((t) =>
    saveStockDraft(t, ctx, "ITEM_IN", {
      id: ub.id,
      clientKey: randomUUID(),
      input: isian("ITEM_IN", g1, [[a.pcs, "2", "100"]]),
    }),
  );
  const ubah = (await prisma.stockDocument.findUniqueOrThrow({ where: { id: ub.id } })).updatedById;
  cek("pengubah draf tercatat", `${sebelumUbah} ${ubah === ctx.userId}`, "null true");
  await tx((t) => deleteStockDraft(t, ctx, "ITEM_IN", ub.id));

  // Hapus Saldo Awal seperti iPOS: draf dihapus, yang terposting dibatalkan, semuanya sekaligus
  const saAkun = await prisma.account.create({ data: { code: `${P}-SA_HPP`, name: "SA_HPP", type: "EQUITY" } });
  await prisma.accountMapping.create({ data: { branchId: cab, key: "SA_HPP", accountId: saAkun.id } });
  const saAwal = await stok(a.id, g1);
  const saDok = async (n: string, qty: string) =>
    prisma.stockDocument.create({
      data: {
        number: `${P}-${n}`,
        type: "OPENING",
        date: new Date(),
        toWarehouseId: g1,
        branchId: cab,
        userId: ctx.userId,
        lines: { create: { itemId: a.id, itemUnitId: a.pcs, qty, cost: "900", conversion: "1" } },
      },
    });
  const sa1 = await saDok("SA1", "5");
  await tx((t) => postOpening(t, ctx, sa1.id));
  await saDok("SA2", "7");
  cek("saldo awal masuk", await stok(a.id, g1), String(Number(saAwal) + 5));
  cek("persediaan = nilai stok setelah saldo awal", await saldo(cab, akun.ITEM_PERS), await nilaiStok(cab));
  const sa = await tx((t) => clearOpening(t, ctx, "salah input"));
  cek("hapus saldo awal: 1 dibatalkan, 1 draf dihapus", `${sa.voided} ${sa.deleted}`, "1 1");
  cek("hapus saldo awal: stok kembali", await stok(a.id, g1), saAwal);
  cek("persediaan = nilai stok setelah hapus saldo awal", await saldo(cab, akun.ITEM_PERS), await nilaiStok(cab));
  await tolak("hapus saldo awal lagi", () => tx((t) => clearOpening(t, ctx, "lagi")), "Tidak ada saldo awal");

  // Opname pindai seperti iPOS: satu barang dihitung dan langsung diposting
  const opAwal = await stok(a.id, g1);
  const kunciOp = randomUUID();
  const op = await tx((t) =>
    quickOpname(t, ctx, {
      clientKey: kunciOp,
      warehouseId: g1,
      itemUnitId: a.pcs,
      qty: String(Number(opAwal) - 1),
      counterAccountId: null,
    }),
  );
  cek("opname pindai: buku dan selisih", `${op.systemQty} ${op.diff}`, `${opAwal} -1`);
  cek("opname pindai: stok langsung berubah", await stok(a.id, g1), String(Number(opAwal) - 1));
  const opUlang = await tx((t) =>
    quickOpname(t, ctx, { clientKey: kunciOp, warehouseId: g1, itemUnitId: a.pcs, qty: "0", counterAccountId: null }),
  );
  cek(
    "opname pindai: klik ganda tidak menghitung dua kali",
    `${opUlang.number} ${await stok(a.id, g1)}`,
    `${op.number} ${Number(opAwal) - 1}`,
  );
  cek("persediaan = nilai stok setelah opname pindai", await saldo(cab, akun.ITEM_PERS), await nilaiStok(cab));
  await tx((t) => voidStockDoc(t, ctx, "OPNAME", op.id, "Hapus opname dari Data Opname"));
  cek("hapus opname pindai: stok kembali", await stok(a.id, g1), opAwal);

  // Edit dokumen tersimpan seperti iPOS = batalkan + draf baru berisi data yang sama
  const isiDok = async (id: number) => {
    const d = await prisma.stockDocument.findUniqueOrThrow({
      where: { id },
      include: { lines: { orderBy: { id: "asc" } } },
    });
    return `${d.toWarehouseId}/${d.fromWarehouseId} ${d.note} ${d.lines.map((l) => `${l.itemUnitId}:${l.qty}@${l.cost}`).join(",")}`;
  };
  const stokAwal = await stok(a.id, g1);
  const rm = await simpan(ctx, "ITEM_IN", g1, [[a.pcs, "3", "1500"]]);
  await tx((t) => postItemIn(t, ctx, rm.id));
  const rmBaru = await tx((t) => reviseStockDoc(t, ctx, "ITEM_IN", rm.id, "salah harga"));
  const rmLama = await prisma.stockDocument.findUniqueOrThrow({ where: { id: rm.id } });
  cek("ubah item masuk: lama batal", `${rmLama.status} ${rmLama.voidReason}`, "VOID Batal untuk diubah: salah harga");
  cek("ubah item masuk: draf baru sama", await isiDok(rmBaru.id), await isiDok(rm.id));
  cek("ubah item masuk: stok kembali", await stok(a.id, g1), stokAwal);
  await tx((t) => postItemIn(t, ctx, rmBaru.id));
  const rk = await simpan(ctx, "ITEM_OUT", g1, [[a.pcs, "1"]]);
  await tx((t) => postItemOut(t, ctx, rk.id));

  const rkBaru = await tx((t) => reviseStockDoc(t, ctx, "ITEM_OUT", rk.id, "salah jumlah"));
  cek("ubah item keluar: draf baru sama", await isiDok(rkBaru.id), await isiDok(rk.id));
  await tx((t) => deleteStockDraft(t, ctx, "ITEM_OUT", rkBaru.id));
  const rt = await simpan(ctx, "TRANSFER", g1, [[a.pcs, "1"]], g2);
  await tx((t) => postTransfer(t, ctx, rt.id));
  const rtBaru = await tx((t) => reviseStockDoc(t, ctx, "TRANSFER", rt.id, "salah gudang"));
  cek("ubah transfer: draf baru sama", await isiDok(rtBaru.id), await isiDok(rt.id));
  await tx((t) => deleteStockDraft(t, ctx, "TRANSFER", rtBaru.id));
  await tx((t) => voidStockDoc(t, ctx, "ITEM_IN", rmBaru.id, "uji selesai"));
  cek("persediaan = nilai stok setelah ubah", await saldo(cab, akun.ITEM_PERS), await nilaiStok(cab));

  // aturan dan batas cabang
  await tolak(
    "gudang cabang lain",
    () => simpan(ctx, "ITEM_IN", B.gudang[0], [[a.pcs, "1", "1"]]),
    "bukan milik cabang ini",
  );
  await tolak(
    "dokumen cabang lain",
    () => tx((t) => voidStockDoc(t, B.ctx, "ITEM_IN", m1.id, "uji")),
    "tidak ditemukan",
  );
  await tolak(
    "draf terposting tidak bisa diubah",
    () => tx((t) => saveStockDraft(t, ctx, "ITEM_IN", { id: m1.id, clientKey: randomUUID(), input })),
    "sudah diposting",
  );
  await tolak("jumlah 0", () => simpan(ctx, "ITEM_IN", g1, [[a.pcs, "0", "1"]]), "lebih dari 0");
  await tolak("harga minus", () => simpan(ctx, "ITEM_IN", g1, [[a.pcs, "1", "-5"]]), "harga pokok tidak valid");
  await tolak(
    "tanggal besok",
    async () =>
      tx((t) =>
        saveStockDraft(t, ctx, "ITEM_IN", {
          id: null,
          clientKey: randomUUID(),
          input: { ...input, date: "2099-01-01" },
        }),
      ),
    "melewati hari ini",
  );
  const jasa = await prisma.item.create({
    data: {
      code: `${P}-J`,
      name: "Jasa",
      type: "SERVICE",
      units: {
        create: { unitId: (await prisma.itemUnit.findUniqueOrThrow({ where: { id: a.pcs } })).unitId, conversion: "1" },
      },
    },
    include: { units: true },
  });
  await tolak(
    "jasa tidak punya stok",
    () => simpan(ctx, "ITEM_IN", g1, [[jasa.units[0].id, "1", "1"]]),
    "bukan barang",
  );

  // item keluar barang rakitan (Data Rakitan iPOS): yang keluar komponennya, komponen jasa dilewati
  const rakitan = await prisma.item.create({
    data: {
      code: `${P}-R`,
      name: "Rakitan",
      type: "ASSEMBLY",
      units: {
        create: { unitId: (await prisma.itemUnit.findUniqueOrThrow({ where: { id: a.pcs } })).unitId, conversion: "1" },
      },
    },
    include: { units: true },
  });
  await prisma.assemblyPart.createMany({
    data: [
      { assemblyId: rakitan.id, componentId: a.id, qty: "2" },
      { assemblyId: rakitan.id, componentId: jasa.id, qty: "1" },
    ],
  });
  await tolak(
    "rakitan tidak bisa masuk",
    () => simpan(ctx, "ITEM_IN", g1, [[rakitan.units[0].id, "1", "1"]]),
    "bukan barang",
  );
  const aSebelum = await stok(a.id, g1);
  const kr = await simpan(ctx, "ITEM_OUT", g1, [[rakitan.units[0].id, "3"]]);
  await tx((t) => postItemOut(t, ctx, kr.id));
  cek("rakitan keluar: komponen berkurang 3 x 2", await stok(a.id, g1), String(Number(aSebelum) - 6));
  cek("rakitan sendiri tidak punya stok", await stok(rakitan.id, g1), 0);
  cek("persediaan = nilai stok setelah rakitan keluar", await saldo(cab, akun.ITEM_PERS), await nilaiStok(cab));
  await tolak(
    "rakitan melebihi stok komponen",
    async () => {
      const x = await simpan(ctx, "ITEM_OUT", g1, [[rakitan.units[0].id, "99999"]]);
      await tx((t) => postItemOut(t, ctx, x.id));
    },
    "stok di gudang tidak cukup",
  );
  await tx((t) => voidStockDoc(t, ctx, "ITEM_OUT", kr.id, "uji rakitan"));
  cek("batal rakitan: komponen kembali", await stok(a.id, g1), aSebelum);
  cek("persediaan = nilai stok setelah batal rakitan", await saldo(cab, akun.ITEM_PERS), await nilaiStok(cab));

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
  tx((t) =>
    postSale(
      t,
      { branch: d.A.ctx.branch, userId: d.A.ctx.userId, canDiscount: false },
      parseSale({
        clientKey: randomUUID(),
        warehouseId: g,
        expectedTotal: String(5000 * qty),
        payments: [{ method: "CASH", amount: String(5000 * qty) }],
        lines: [{ itemUnitId, qty: String(qty) }],
      }),
    ),
  );

async function ujiOpname(d: Data) {
  console.log("\n== Opname ==");
  const { A, B, barang } = d;
  const [a, b, c] = barang;
  const [g1] = A.gudang;
  const { ctx, akun } = A;
  const cab = ctx.branch.id;
  await tx((t) => openShift(t, { branchId: cab, userId: ctx.userId, openingCash: new Prisma.Decimal(0) }));
  const isi = await simpan(ctx, "ITEM_IN", g1, [
    [a.pcs, "1", "1000"],
    [c.pcs, "5", "2000"],
  ]); // a: 19 + 1 = 20, b: 10, c: 5
  await tx((t) => postItemIn(t, ctx, isi.id));

  const lembar = async (units: number[]) => {
    const o = await tx((t) => createOpname(t, ctx, { clientKey: randomUUID(), warehouseId: g1, note: null }));
    for (const u of units) await tx((t) => addOpnameItem(t, ctx, o.id, u));
    const lines = await prisma.stockDocumentLine.findMany({ where: { stockDocumentId: o.id }, orderBy: { id: "asc" } });
    return { id: o.id, baris: new Map(lines.map((l) => [l.itemId, l.id])) };
  };
  const hitungBarang = (o: { id: number; baris: Map<number, number> }, itemId: number, qty: string) =>
    tx((t) => countOpnameLine(t, ctx, o.id, o.baris.get(itemId)!, qty));

  const o1 = await lembar([a.pcs, b.pcs, c.pcs]);
  await tolak(
    "item yang sama dua kali",
    () => tx((t) => addOpnameItem(t, ctx, o1.id, a.dus)),
    "sudah ada di lembar ini",
  );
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
  cek(
    "akun selisih opname: kurang 2 x 1000, lebih 1 x 900",
    `${sebelum} ${await saldo(cab, akun.OP_HPP)}`,
    "0.00 1100.00",
  );
  const tersimpan = await prisma.stockDocumentLine.findMany({
    where: { stockDocumentId: o1.id },
    orderBy: { id: "asc" },
  });
  cek(
    "dokumen menyimpan sistem, fisik, selisih",
    tersimpan.map((l) => `${l.systemQty}/${l.qty}/${opnameDiff(l)}`).join(" "),
    "20/18/-2 8/9/1",
  );
  const mutasi = await prisma.stockMovement.findMany({
    where: { refType: "OPNAME", stockLineId: { in: tersimpan.map((l) => l.id) } },
    orderBy: { id: "asc" },
  });
  cek("selisih = mutasi", mutasi.map((m) => m.qty).join(" "), "-2 1");
  cek("persediaan = nilai stok", await saldo(cab, akun.ITEM_PERS), await nilaiStok(cab));

  // dua lembar menghitung barang yang sama
  const [o2, o3] = [await lembar([a.pcs]), await lembar([a.pcs])];
  await hitungBarang(o2, a.id, "14");
  await hitungBarang(o3, a.id, "14");
  const dua = await Promise.allSettled([o2, o3].map((o) => tx((t) => postOpname(t, ctx, o.id))));
  cek(
    "dua opname barang sama: hanya satu masuk",
    `${dua.filter((x) => x.status === "fulfilled").length} ${await stok(a.id, g1)}`,
    "1 14",
  );
  const kalah = dua[0].status === "rejected" ? o2 : o3;
  cek(
    "pesan",
    (dua.find((x) => x.status === "rejected") as PromiseRejectedResult).reason.message.includes(
      "Hitung ulang barang ini",
    ),
    true,
  );
  await tx((t) => resetOpnameLine(t, ctx, kalah.id, kalah.baris.get(a.id)!));
  await hitungBarang(kalah, a.id, "14");
  const nol = await tx((t) => postOpname(t, ctx, kalah.id));
  cek("hitung ulang: tanpa selisih, tetap bisa diposting", `${nol.changed} ${await stok(a.id, g1)}`, "0 14");
  await tx((t) => voidStockDoc(t, ctx, "OPNAME", kalah.id, "uji batal"));
  cek(
    "batal opname tanpa selisih",
    (await prisma.stockDocument.findUniqueOrThrow({ where: { id: kalah.id } })).status,
    "VOID",
  );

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
  cek(
    "persediaan = nilai stok (termasuk penyesuaian HPP)",
    await saldo(cab, akun.ITEM_PERS),
    new Prisma.Decimal(await nilaiStok(cab)).sub(await selisihHpp(cab)).toFixed(2),
  );

  // penjualan beruntun selama menghitung
  const o5 = await lembar([a.pcs]);
  const awal = Number(await stok(a.id, g1));
  const ramai = [
    jual(d, a.pcs, 1),
    jual(d, a.pcs, 1),
    hitungBarang(o5, a.id, String(awal)),
    jual(d, a.pcs, 1),
    jual(d, a.pcs, 1),
  ];
  const hasil = await Promise.allSettled(ramai);
  cek(
    "penjualan saat menghitung tidak ada yang gagal",
    hasil
      .filter((x) => x.status === "rejected")
      .map((x) => (x as PromiseRejectedResult).reason.message)
      .join("; "),
    "",
  );
  const sel = Number((hasil[2] as PromiseFulfilledResult<{ diff: string }>).value.diff);
  await Promise.all([tx((t) => postOpname(t, ctx, o5.id)), jual(d, a.pcs, 1)]);
  cek("stok akhir = awal - 5 terjual + selisih", await stok(a.id, g1), awal - 5 + sel);

  const o6 = await lembar([]);
  const m = await tx((t) => loadOpnameItems(t, ctx, o6.id, null));
  cek("muat barang yang punya stok", `${m.added} ${m.left}`, "3 0");
  cek("muat lagi tidak menggandakan", (await tx((t) => loadOpnameItems(t, ctx, o6.id, null))).added, 0);
  await tolak("cabang lain", () => tx((t) => postOpname(t, B.ctx, o6.id)), "tidak ditemukan");
  await tolak(
    "baris lembar lain",
    () => tx((t) => countOpnameLine(t, ctx, o6.id, o5.baris.get(a.id)!, "1")),
    "Baris tidak ditemukan",
  );
  const barisA = (await prisma.stockDocumentLine.findFirstOrThrow({ where: { stockDocumentId: o6.id, itemId: a.id } }))
    .id;
  const punya = new Prisma.Decimal(await stok(a.id, g1));
  const dus = await tx((t) => countOpnameLine(t, ctx, o6.id, barisA, "2", a.dus));
  cek("dihitung dalam dus", dus.diff, punya.neg().add(24));
  await tolak(
    "satuan milik item lain",
    () => tx((t) => countOpnameLine(t, ctx, o6.id, barisA, "1", b.dus)),
    "Satuan item tidak ditemukan",
  );
}
async function ujiLaporan(d: Data) {
  console.log("\n== Laporan ==");
  const { A, barang } = d;
  const cab = A.ctx.branch.id;
  const semua = { branchId: cab, warehouseId: null, categoryId: null, q: "" };
  const hal = { skip: 0, take: 100 };
  const awal = { from: new Date(0), toExclusive: new Date(Date.now() + 86_400_000) };
  const rows = await listMutation(prisma, semua, awal, hal);
  const total = await totalMutation(prisma, semua, awal);
  cek("mutasi: nilai akhir = nilai stok", new Prisma.Decimal(total.endValue).toFixed(2), await nilaiStok(cab));
  const saldoAkhir = await prisma.stockBalance.groupBy({
    by: ["itemId"],
    where: { warehouse: { branchId: cab } },
    _sum: { qty: true },
  });
  cek(
    "mutasi: stok akhir = saldo tersimpan",
    rows.filter((r) => !new Prisma.Decimal(r.endQty).eq(saldoAkhir.find((s) => s.itemId === r.id)?._sum.qty ?? 0))
      .length,
    0,
  );
  // dipotong di tengah: akhir periode pertama = awal periode kedua
  const semuaMutasi = await prisma.stockMovement.findMany({
    where: { warehouse: { branchId: cab } },
    orderBy: { date: "asc" },
    select: { date: true },
  });
  const tengah = semuaMutasi[Math.floor(semuaMutasi.length / 2)].date;
  const satu = await totalMutation(prisma, semua, { from: awal.from, toExclusive: tengah });
  const dua = await totalMutation(prisma, semua, { from: tengah, toExclusive: awal.toExclusive });
  cek("mutasi: akhir periode 1 = awal periode 2", satu.endValue, dua.openValue);
  const sebelum = await prisma.stockMovement.aggregate({
    _sum: { value: true },
    where: { warehouse: { branchId: cab }, date: { lt: tengah } },
  });
  cek(
    "mutasi: batas waktu sama dengan Prisma",
    new Prisma.Decimal(satu.endValue).toFixed(2),
    new Prisma.Decimal(sebelum._sum.value ?? 0).toFixed(2),
  );
  const perGudang = await Promise.all(
    (await prisma.warehouse.findMany({ where: { branchId: cab } })).map((w) =>
      totalMutation(prisma, { ...semua, warehouseId: w.id }, awal),
    ),
  );
  cek(
    "mutasi: jumlah per gudang = semua gudang",
    perGudang.reduce((s, t) => s.add(t.endValue), new Prisma.Decimal(0)).toFixed(2),
    new Prisma.Decimal(total.endValue).toFixed(2),
  );

  const a = barang[0];
  const punya = new Prisma.Decimal(
    (
      await prisma.stockBalance.aggregate({
        _sum: { qty: true },
        where: { itemId: a.id, warehouse: { branchId: cab, isTransit: false } },
      })
    )._sum.qty ?? 0,
  );
  const rendah = async (min: Prisma.Decimal, q = a.code) => {
    await prisma.item.update({ where: { id: a.id }, data: { minStock: min } });
    const f = { ...semua, q };
    const r = await listLowStock(prisma, f, hal);
    return `${await countLowStock(prisma, f)} ${r[0]?.short ?? "-"}`;
  };
  cek("minimum: stok sama dengan batas ikut masuk, seperti iPOS", await rendah(punya), "1 0.0000");
  cek("minimum: stok di atas batas tidak masuk", await rendah(punya.sub("0.5")), "0 -");
  cek("minimum: tanpa batas tidak masuk", await rendah(punya.mul(0)), "0 -");
  cek("minimum: kurang 1,5", await rendah(punya.add("1.5")), "1 1.5000");
  cek("pencarian % dan _ apa adanya", await rendah(punya.add(1), "%_"), "0 -");
  // saringan supplier dan urutan, seperti Stok Minimum iPOS
  const [bb] = d.barang.slice(1);
  await prisma.item.update({ where: { id: bb.id }, data: { minStock: "1000000" } });
  const sup = await prisma.supplier.create({ data: { code: `${P}-SUP`, name: `${P} Supplier` } });
  await prisma.item.update({ where: { id: a.id }, data: { supplierId: sup.id } });
  const kode = async (f: Partial<StockFilter>) =>
    (await listLowStock(prisma, { ...semua, q: P, ...f }, hal)).map((r) => r.code).join(" ");
  cek("minimum: saringan supplier", await kode({ supplierId: sup.id }), a.code);
  cek("minimum: urut kekurangan terbesar", (await kode({ sort: "kurang" })).split(" ")[0], bb.code);
  await prisma.item.update({ where: { id: a.id }, data: { supplierId: null } });
  await prisma.item.update({ where: { id: bb.id }, data: { minStock: 0 } });
  await prisma.supplier.delete({ where: { id: sup.id } });
}
async function ujiTransfer(d: Data) {
  console.log("\n== Transfer ==");
  const { A, B, barang } = d;
  const [a, b] = barang;
  const [g1, g2] = A.gudang;
  const [g3] = B.gudang;
  const total = async (itemId: number) =>
    (await prisma.stockBalance.aggregate({ _sum: { qty: true }, where: { itemId } }))._sum.qty!.toString();
  const pers = async (x: Data["A"]) => [
    await saldo(x.ctx.branch.id, x.akun.ITEM_PERS),
    new Prisma.Decimal(await nilaiStok(x.ctx.branch.id)).sub(await selisihHpp(x.ctx.branch.id)).toFixed(2),
  ];
  const cocok = async (nama: string) => {
    for (const [k, x] of [
      ["A", A],
      ["B", B],
    ] as const) {
      const [gl, nilai] = await pers(x);
      cek(`${nama}: persediaan cabang ${k} = nilai stok`, gl, nilai);
    }
  };
  const kirim = (ctx: StockCtx, dari: number, ke: number, lines: Baris[]) => simpan(ctx, "TRANSFER", dari, lines, ke);

  const isi = await simpan(A.ctx, "ITEM_IN", g1, [
    [b.pcs, "3", "1234.57"],
    [b.pcs, "3", "777.33"],
  ]);
  await tx((t) => postItemIn(t, A.ctx, isi.id));
  const semula = await total(a.id);
  const asal = Number(await stok(a.id, g1));

  // dalam satu cabang
  const t1 = await kirim(A.ctx, g1, g2, [[a.pcs, "5"]]);
  cek("langsung diterima", (await tx((t) => postTransfer(t, A.ctx, t1.id))).received, true);
  cek("transfer 5: asal, tujuan", `${await stok(a.id, g1)} ${await stok(a.id, g2)}`, `${asal - 5} 5`);
  cek("transfer 5: total stok semua gudang tetap", await total(a.id), semula);
  cek("tanpa jurnal", await prisma.journal.count({ where: { refNo: t1.number } }), 0);
  await tx((t) => voidTransfer(t, A.ctx, t1.id, "uji batal"));
  cek("batal transfer", `${await stok(a.id, g1)} ${await stok(a.id, g2)}`, `${asal} 0`);

  await tolak("gudang sama", () => kirim(A.ctx, g1, g1, [[a.pcs, "1"]]), "tidak boleh sama");
  await tolak("asal gudang cabang lain", () => kirim(A.ctx, g3, g1, [[a.pcs, "1"]]), "bukan milik cabang ini");
  const lebih = await kirim(A.ctx, g1, g2, [[a.pcs, "1000"]]);
  await tolak("stok kurang", () => tx((t) => postTransfer(t, A.ctx, lebih.id)), "tidak cukup");

  // antar cabang: kirim, masih di jalan, lalu terima
  const t2 = await kirim(A.ctx, g1, g3, [
    [a.pcs, "5"],
    [b.pcs, "4"],
    [b.pcs, "3"],
  ]);
  await tolak(
    "draf belum terlihat penerima",
    () => tx((t) => receiveTransfer(t, B.ctx, t2.id)),
    "Kiriman tidak ditemukan",
  );
  cek("menunggu diterima", (await tx((t) => postTransfer(t, A.ctx, t2.id))).received, false);
  const transit = (await prisma.warehouse.findFirstOrThrow({ where: { branchId: A.ctx.branch.id, isTransit: true } }))
    .id;
  cek(
    "di jalan: asal, transit, tujuan",
    `${await stok(a.id, g1)} ${await stok(a.id, transit)} ${await stok(a.id, g3)}`,
    `${asal - 5} 5 0`,
  );
  cek("di jalan: total tetap", await total(a.id), semula);
  await cocok("di jalan");
  await tolak("gudang transit tidak bisa dipilih", () => kirim(A.ctx, transit, g1, [[a.pcs, "1"]]), "tidak ditemukan");
  await tolak("transit sebagai tujuan", () => kirim(A.ctx, g1, transit, [[a.pcs, "1"]]), "tidak ditemukan");
  await tolak(
    "pengirim tidak bisa menerima sendiri",
    () => tx((t) => receiveTransfer(t, A.ctx, t2.id)),
    "Kiriman tidak ditemukan",
  );

  // kiriman kedua barang sama, biaya lain, masih di jalan bersamaan
  const isi2 = await simpan(A.ctx, "ITEM_IN", g2, [[a.pcs, "4", "9999"]]);
  await tx((t) => postItemIn(t, A.ctx, isi2.id));
  const t3 = await kirim(A.ctx, g2, g3, [[a.pcs, "4"]]);
  await tx((t) => postTransfer(t, A.ctx, t3.id));
  // tujuan sedang minus 2: kiriman menutupnya
  await prisma.item.update({ where: { id: a.id }, data: { costPrice: "900" } });
  await tx((t) =>
    openShift(t, { branchId: B.ctx.branch.id, userId: B.ctx.userId, openingCash: new Prisma.Decimal(0) }),
  );
  await tx((t) =>
    postSale(
      t,
      { branch: B.ctx.branch, userId: B.ctx.userId, canDiscount: false },
      parseSale({
        clientKey: randomUUID(),
        warehouseId: g3,
        expectedTotal: "10000",
        payments: [{ method: "CASH", amount: "10000" }],
        lines: [{ itemUnitId: a.pcs, qty: "2" }],
      }),
    ),
  );
  const hasil = await Promise.allSettled([1, 2, 3].map(() => tx((t) => receiveTransfer(t, B.ctx, t3.id))));
  cek("terima 3x bersamaan: satu berhasil", hasil.filter((x) => x.status === "fulfilled").length, 1);
  const lapis = await prisma.stockLayer.findFirstOrThrow({ where: { itemId: a.id, warehouseId: g3 } });
  cek(
    "yang diterima kiriman ini, bukan kiriman lama yang masih di jalan",
    `${lapis.unitCost} ${await stok(a.id, transit)}`,
    "9999 5",
  );
  cek("menutup stok minus cabang tujuan", await stok(a.id, g3), 2);
  await cocok("diterima menutup minus");

  // penolakan
  await tx((t) => rejectTransfer(t, B.ctx, t2.id, "barang rusak"));
  cek("ditolak: kembali ke gudang asal", `${await stok(a.id, g1)} ${await stok(a.id, transit)}`, `${asal} 0`);
  const tolakDoc = await prisma.stockDocument.findUniqueOrThrow({ where: { id: t2.id } });
  cek("jejak penolakan", `${tolakDoc.status} ${tolakDoc.voidReason}`, `VOID Ditolak cabang ${P}B: barang rusak`);
  await tolak(
    "terima setelah ditolak",
    () => tx((t) => receiveTransfer(t, B.ctx, t2.id)),
    "sudah dibatalkan atau ditolak",
  );
  await cocok("ditolak");

  // terima biaya pecahan, dan batal oleh pengirim
  const t4 = await kirim(A.ctx, g1, g3, [
    [a.pcs, "3"],
    [b.pcs, "7.3333"],
    [b.pcs, "2"],
  ]);
  await tx((t) => postTransfer(t, A.ctx, t4.id));
  await tx((t) => receiveTransfer(t, B.ctx, t4.id));
  await cocok("biaya pecahan");
  const antar = new Prisma.Decimal(await saldo(A.ctx.branch.id, A.akun.TR_ANTAR)).add(
    await saldo(B.ctx.branch.id, B.akun.TR_ANTAR),
  );
  cek("akun antar cabang kedua cabang saling menghapus", antar.toFixed(2), "0.00");
  await tolak(
    "batal setelah diterima",
    () => tx((t) => voidTransfer(t, A.ctx, t4.id, "uji")),
    "sudah diterima cabang tujuan",
  );
  const t5 = await kirim(A.ctx, g1, g3, [[a.pcs, "1"]]);
  await tx((t) => postTransfer(t, A.ctx, t5.id));
  const adu = await Promise.allSettled([
    tx((t) => voidTransfer(t, A.ctx, t5.id, "uji")),
    tx((t) => receiveTransfer(t, B.ctx, t5.id)),
  ]);
  cek("batal dan terima bersamaan: satu menang", adu.filter((x) => x.status === "fulfilled").length, 1);
  cek("transit kosong", await stok(a.id, transit), 0);

  // saling kirim dan saling terima bersamaan tidak boleh macet
  const pergi = await Promise.all(
    [1, 2, 3].map(() =>
      kirim(A.ctx, g1, g3, [
        [a.pcs, "1"],
        [b.pcs, "0.5"],
      ]),
    ),
  );
  const pulang = await Promise.all(
    [1, 2, 3].map(() =>
      kirim(B.ctx, g3, g1, [
        [b.pcs, "0.5"],
        [a.pcs, "1"],
      ]),
    ),
  );
  await Promise.all([
    ...pergi.map((x) => tx((t) => postTransfer(t, A.ctx, x.id))),
    ...pulang.map((x) => tx((t) => postTransfer(t, B.ctx, x.id))),
  ]);
  const terima = await Promise.allSettled([
    ...pergi.map((x) => tx((t) => receiveTransfer(t, B.ctx, x.id))),
    ...pulang.map((x) => tx((t) => receiveTransfer(t, A.ctx, x.id))),
  ]);
  cek(
    "6 penerimaan dua arah bersamaan",
    terima.map((x) => (x.status === "fulfilled" ? "ok" : (x.reason as Error).message)).join(" "),
    "ok ok ok ok ok ok",
  );
  await cocok("dua arah");

  // akun antar cabang belum sama
  await prisma.accountMapping.update({
    where: { branchId_key: { branchId: B.ctx.branch.id, key: "TR_ANTAR" } },
    data: { accountId: B.akun.ITEM_HPP },
  });
  const t6 = await kirim(A.ctx, g1, g3, [[a.pcs, "1"]]);
  await tolak("akun TR_ANTAR berbeda", () => tx((t) => postTransfer(t, A.ctx, t6.id)), "harus sama");
  await prisma.accountMapping.delete({ where: { branchId_key: { branchId: B.ctx.branch.id, key: "TR_ANTAR" } } });
  await tolak(
    "akun TR_ANTAR belum diatur",
    () => tx((t) => postTransfer(t, A.ctx, t6.id)),
    `belum diatur untuk cabang ${P}B`,
  );
}
/** Nilai mutasi tidak memuat penyesuaian HPP stok minus; selisihnya ada di jurnal "_SELISIH". */
async function selisihHpp(branchId: number) {
  const r = await prisma.journalLine.aggregate({
    _sum: { debit: true, credit: true },
    where: { account: { code: { endsWith: "ITEM_HPP" } }, journal: { branchId, refType: { endsWith: "_SELISIH" } } },
  });
  return new Prisma.Decimal(r._sum.debit ?? 0).sub(r._sum.credit ?? 0);
}

async function main() {
  const d = await siapkan(P);
  await ujiMasukKeluar(d);
  await ujiOpname(d);
  await ujiTransfer(d);
  await ujiLaporan(d);
  const ids = d.barang.map((b) => b.id);
  cek("saldo = jumlah mutasi", (await verifyBalances(prisma, ids)).length, 0);
  cek("lapisan = saldo", (await verifyLayers(prisma, ids)).length, 0);
}
main()
  .catch((e) => {
    hitung.gagal++;
    console.error(e);
  })
  .finally(async () => {
    await bersihkan(P);
    console.log(hitung.gagal ? `\n${hitung.gagal} GAGAL` : "\nSEMUA LULUS");
    process.exitCode = hitung.gagal ? 1 : 0;
    await prisma.$disconnect();
  });
