// Uji akun lawan pilihan pengguna di dokumen persediaan, serta isian Excel lembar opname dan saldo awal item.
// Cabang uji UJILEMBAR, dihapus otomatis.   npx tsx prisma/uji/test-lembar-stok.ts
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { localDate } from "../../src/lib/core/dates";
import { prisma } from "../../src/lib/core/prisma";
import {
  counterAccounts,
  parseStockDraft,
  postItemIn,
  postItemOut,
  saveStockDraft,
  voidStockDoc,
} from "../../src/lib/stock/stock-doc";
import { createOpname, postOpname } from "../../src/lib/stock/stock-opname";
import { readStockSheet, saveStockSheet, type SheetKind } from "../../src/lib/stock/stock-sheet";
import { readXlsx } from "../../src/lib/xlsx/read";
import { writeXlsx } from "../../src/lib/xlsx/write";
import { siapkanKeuangan } from "./uji-keuangan-data";
import { barangBerseri, bersihkan, cek, hitung, saldo, stok, tolak, tx } from "./uji-stok-data";

const P = "UJILEMBAR";
const ANGKA = ["Jumlah", "Jumlah fisik", "Harga pokok"];
/** Berkas sungguhan: ditulis lalu dibaca lagi, jadi bentuk selnya sama dengan unggahan. */
const berkas = (judul: string[], baris: (string | null)[][]) =>
  readXlsx(
    new Uint8Array(
      writeXlsx(
        "Uji",
        judul.map((header) => ({ header, number: ANGKA.includes(header) })),
        baris,
      ),
    ),
    5000,
  );

async function main() {
  await bersihkan(P);
  const d = await siapkanKeuangan(P);
  const { ctx, akun, gudang } = d.A;
  const cab = ctx.branch.id;
  const [a, b, c] = d.barang;
  const hari = localDate(new Date(), ctx.branch.timezone);

  console.log("-- akun lawan");
  const simpan = (type: "ITEM_IN" | "ITEM_OUT", counterAccountId: unknown, qty: string) =>
    tx((t) =>
      saveStockDraft(t, ctx, type, {
        id: null,
        clientKey: randomUUID(),
        input: parseStockDraft(
          {
            warehouseId: gudang[0],
            date: hari,
            counterAccountId,
            lines: [{ itemUnitId: a.pcs, qty, cost: "1000" }],
          },
          type,
        ),
      }),
    );
  await tolak("akun persediaan", () => simpan("ITEM_IN", akun.ITEM_PERS, "1"), "adalah akun persediaan");
  await tolak("akun hutang", () => simpan("ITEM_IN", akun.BELI_KREDIT, "1"), "adalah akun hutang");
  await tolak("akun tidak ada", () => simpan("ITEM_IN", 2147483647, "1"), "tidak ditemukan");
  await tolak("akun ngawur", () => simpan("ITEM_IN", "abc", "1"), "tidak valid");
  const pilihan = new Set((await counterAccounts(prisma, cab)).map((x) => x.id));
  cek(
    "daftar pilihan tanpa akun terkendali",
    [d.beban, akun.IM_HPP, akun.ITEM_PERS, akun.JUAL_KREDIT].map((x) => pilihan.has(x)).join(" "),
    "true true false false",
  );
  const m = await simpan("ITEM_IN", d.modal, "10");
  await tx((t) => postItemIn(t, ctx, m.id));
  const m2 = await simpan("ITEM_IN", 0, "2");
  await tx((t) => postItemIn(t, ctx, m2.id));
  cek(
    "item masuk ke akun pilihan dan bawaan",
    `${await saldo(cab, d.modal)} ${await saldo(cab, akun.IM_HPP)}`,
    "-10000.00 -2000.00",
  );
  const k = await simpan("ITEM_OUT", d.beban, "3");
  await prisma.account.update({ where: { id: d.beban }, data: { active: false } });
  await tolak("akun dinonaktifkan sebelum posting", () => tx((t) => postItemOut(t, ctx, k.id)), "nonaktif");
  await prisma.account.update({ where: { id: d.beban }, data: { active: true } });
  await tx((t) => postItemOut(t, ctx, k.id));
  cek("item keluar ke akun pilihan", `${await saldo(cab, d.beban)} ${await saldo(cab, akun.IK_HPP)}`, "3000.00 0.00");
  await tx((t) => voidStockDoc(t, ctx, "ITEM_OUT", k.id, "uji"));
  cek("pembatalan membalik akun yang sama", await saldo(cab, d.beban), "0.00");

  console.log("-- opname dari Excel");
  const sn = await barangBerseri(P);
  await prisma.itemUnit.update({ where: { id: b.dus }, data: { barcode: `${P}-BAR` } });
  const baca = (kind: SheetKind, judul: string[], baris: (string | null)[][]) =>
    readStockSheet(prisma, kind, berkas(judul, baris));
  const J = ["Kode *", "Nama", "Satuan", "Jumlah fisik"];
  const salah = await baca("opname", J, [
    ["TIDAK-ADA", "", "", "1"],
    [a.code, "", "karung", "1"],
    [sn.code, "", "", "1"],
    [a.code, "", "", "5"],
    [a.code.toLowerCase(), "", "", "6"],
    [`${P}-BAR`, "", `${P}-pcs`, "1"],
    ["", "", "", "4"],
    [c.code, "", "", null],
  ]);
  cek(
    "tiap kesalahan menyebut baris dan kolomnya",
    salah.errors.map((e) => `${e.row}${e.column[0]}`).join(" "),
    "2K 3S 4K 6K 7S 8K",
  );
  await tolak("kolom wajib tidak ada", () => baca("opname", ["Kode"], [["X"]]), "Kolom Jumlah tidak ditemukan");
  await tolak("semua jumlah kosong", () => baca("opname", J, [[a.code, "", "", null]]), "Tidak ada baris");
  const isi = await baca("opname", J, [
    [a.code, "abaikan", "", "9"],
    [`${P}-BAR`, "", "", "2"],
    [c.code, "", `${P}-PCS`, "0"],
  ]);
  cek("berkas sah", `${isi.rows.length} ${isi.errors.length}`, "3 0");
  const o = await tx((t) => createOpname(t, ctx, { clientKey: randomUUID(), warehouseId: gudang[0], note: null }));
  cek("tersimpan", await tx((t) => saveStockSheet(t, ctx, "opname", o.id, isi.rows)), 3);
  const ulang = await baca("opname", J, [[a.code, "", "", "8"]]);
  await tx((t) => saveStockSheet(t, ctx, "opname", o.id, ulang.rows));
  const baris = await prisma.stockDocumentLine.findMany({ where: { stockDocumentId: o.id }, orderBy: { id: "asc" } });
  cek(
    "unggahan kedua mengganti, tidak menggandakan",
    baris.map((l) => `${l.qty}/${l.systemQty}`).join(" "),
    "8/12 2/0 0/0",
  );
  await tolak(
    "lembar cabang lain",
    () => tx((t) => saveStockSheet(t, d.B.ctx, "opname", o.id, isi.rows)),
    "tidak ditemukan",
  );
  await tx((t) => postOpname(t, ctx, o.id, d.pendapatan));
  cek("stok sesudah opname", `${await stok(a.id, gudang[0])} ${await stok(b.id, gudang[0])}`, "8 48");
  // a kurang 4 x 1.000, b lebih 48 x 900
  cek(
    "selisih ke akun pilihan",
    `${await saldo(cab, d.pendapatan)} ${await saldo(cab, akun.OP_HPP)}`,
    "-39200.00 0.00",
  );

  console.log("-- saldo awal dari Excel");
  const S = ["Kode item", "Satuan", "Jumlah", "Harga pokok", "Nomor seri"];
  const salahSA = await baca("saldoawal", S, [
    [a.code, "", "0", "1000", ""],
    [sn.code, "", "2", "60000", "X1"],
    [b.code, "", "1", "10", "Y1"],
  ]);
  cek(
    "kesalahan saldo awal",
    salahSA.errors.map((e) => `${e.row}${e.column}`).join(" "),
    "2Jumlah 3Nomor seri 4Nomor seri",
  );
  await prisma.itemUnit.update({ where: { id: c.pcs }, data: { cost: "750" } });
  const sa = await baca("saldoawal", S, [
    [sn.code, "", "2", "60000", "x1, x2"],
    [c.code, "", "4.5", "", ""],
  ]);
  const dok = await prisma.stockDocument.create({
    data: {
      number: `${P}-SA1`,
      type: "OPENING",
      date: new Date(),
      toWarehouseId: gudang[0],
      branchId: cab,
      userId: ctx.userId,
    },
  });
  await tx((t) => saveStockSheet(t, ctx, "saldoawal", dok.id, sa.rows));
  const hasil = await prisma.stockDocumentLine.findMany({ where: { stockDocumentId: dok.id }, orderBy: { id: "asc" } });
  cek("isi saldo awal", hasil.map((l) => `${l.qty}x${l.cost}[${l.serialNos}]`).join(" "), "2x60000[X1,X2] 4.5x750[]");
  await tolak(
    "diunggah dua kali",
    () => tx((t) => saveStockSheet(t, ctx, "saldoawal", dok.id, sa.rows)),
    "sudah ada di dokumen ini",
  );
  await tolak(
    "dokumen cabang lain",
    () => tx((t) => saveStockSheet(t, d.B.ctx, "saldoawal", dok.id, sa.rows)),
    "tidak ditemukan",
  );
}

main()
  .catch((e) => {
    hitung.gagal++;
    console.error(e);
  })
  .finally(async () => {
    await bersihkan(P);
    await prisma.$disconnect();
    console.log(hitung.gagal ? `${hitung.gagal} GAGAL` : "SEMUA LULUS");
    process.exitCode = hitung.gagal ? 1 : 0;
  });
