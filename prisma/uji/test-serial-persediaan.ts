// Uji nomor seri di item masuk, item keluar, transfer (dalam dan antar cabang), dan opname (Modul 10).
// Cabang uji UJI10P, dihapus otomatis.   npx tsx prisma/uji/test-serial-persediaan.ts
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { localDate } from "../../src/lib/core/dates";
import { prisma } from "../../src/lib/core/prisma";
import { verifySerials } from "../../src/lib/stock/serial";
import { postStockOut, verifyBalances, verifyLayers } from "../../src/lib/stock/stock";
import {
  parseStockDraft,
  postItemIn,
  postItemOut,
  saveStockDraft,
  voidStockDoc,
  type FormType,
} from "../../src/lib/stock/stock-doc";
import {
  addOpnameItem,
  countOpnameLine,
  createOpname,
  loadOpnameItems,
  postOpname,
  resetOpnameLine,
} from "../../src/lib/stock/stock-opname";
import { postTransfer, receiveTransfer, rejectTransfer, voidTransfer } from "../../src/lib/stock/stock-send";
import {
  barangBerseri,
  bersihkan,
  cek,
  hitung,
  nilaiStok,
  saldo,
  seri,
  siapkan,
  stok,
  tolak,
  tx,
} from "./uji-stok-data";

const P = "UJI10P";

async function main() {
  const d = await siapkan(P);
  const S = await barangBerseri(P);
  const { A, B } = d;
  const [g1, g2] = A.gudang;
  const simpan = (
    type: FormType,
    serials: string[],
    qty = String(serials.length),
    x: object = {},
    id: number | null = null,
  ) =>
    tx((t) =>
      saveStockDraft(t, A.ctx, type, {
        id,
        clientKey: randomUUID(),
        input: parseStockDraft(
          {
            warehouseId: g1,
            date: localDate(new Date(), A.ctx.branch.timezone),
            lines: [{ itemUnitId: S.pcs, qty, cost: "60000", serials }],
            ...x,
          },
          type,
        ),
      }),
    );
  const cocok = async (nama: string) => {
    const buku = async (c: typeof A) =>
      (await nilaiStok(c.ctx.branch.id)) === (await saldo(c.ctx.branch.id, c.akun.ITEM_PERS));
    cek(
      `${nama}: serial = stok, lapisan cocok, nilai = buku`,
      [
        (await verifySerials(prisma, [S.id])).length,
        (await verifyBalances(prisma, [S.id])).length,
        (await verifyLayers(prisma, [S.id])).length,
        await buku(A),
        await buku(B),
      ].join(" "),
      "0 0 0 true true",
    );
  };

  // ---- item masuk dan keluar
  const m1 = await simpan("ITEM_IN", ["A1", "A2"], "6");
  await tolak(
    "item masuk belum lengkap",
    () => tx((t) => postItemIn(t, A.ctx, m1.id)),
    "perlu 6 nomor seri, baru diisi 2",
  );
  await simpan("ITEM_IN", ["A1", "A2", "A3", "A4", "A5", "A6"], "6", {}, m1.id);
  await tx((t) => postItemIn(t, A.ctx, m1.id));
  cek("item masuk", `${await seri(S.id, "A6")} ${await stok(S.id, g1)}`, `IN_STOCK ${P}-G1 6`);
  const k0 = await simpan("ITEM_OUT", ["ZZ"]);
  await tolak("item keluar serial tak dikenal", () => tx((t) => postItemOut(t, A.ctx, k0.id)), "ZZ tidak terdaftar");
  const k1 = await simpan("ITEM_OUT", ["A6"]);
  await tx((t) => postItemOut(t, A.ctx, k1.id));
  cek("item keluar", await seri(S.id, "A6"), "OUT -");
  await tolak(
    "batal item masuk yang sebagian sudah keluar",
    () => tx((t) => voidStockDoc(t, A.ctx, "ITEM_IN", m1.id, "uji")),
    "A6 sudah dipakai",
  );
  await tx((t) => voidStockDoc(t, A.ctx, "ITEM_OUT", k1.id, "uji"));
  cek("batal item keluar", await seri(S.id, "A6"), `IN_STOCK ${P}-G1`);
  await cocok("masuk dan keluar");

  // ---- transfer
  const t1 = await simpan("TRANSFER", ["A5"], "1", { toWarehouseId: g2 });
  await tx((t) => postTransfer(t, A.ctx, t1.id));
  cek("transfer dalam cabang", await seri(S.id, "A5"), `IN_STOCK ${P}-G2`);
  await tx((t) => voidTransfer(t, A.ctx, t1.id, "uji"));
  cek("batal transfer", await seri(S.id, "A5"), `IN_STOCK ${P}-G1`);
  const gb = B.gudang[0];
  const kodeB = (await prisma.warehouse.findUniqueOrThrow({ where: { id: gb } })).code;
  const t2 = await simpan("TRANSFER", ["A4"], "1", { toWarehouseId: gb });
  await tx((t) => postTransfer(t, A.ctx, t2.id));
  cek("dalam perjalanan", (await seri(S.id, "A4")).includes("TRANSIT"), true);
  await tolak(
    "serial di perjalanan tidak bisa keluar",
    () => simpan("ITEM_OUT", ["A4"]).then((x) => tx((t) => postItemOut(t, A.ctx, x.id))),
    "ada di gudang lain",
  );
  await tx((t) => rejectTransfer(t, B.ctx, t2.id, "uji tolak"));
  cek("kiriman ditolak: kembali", await seri(S.id, "A4"), `IN_STOCK ${P}-G1`);
  const t3 = await simpan("TRANSFER", ["A4"], "1", { toWarehouseId: gb });
  await tx((t) => postTransfer(t, A.ctx, t3.id));
  await tx((t) => receiveTransfer(t, B.ctx, t3.id));
  cek("kiriman diterima", await seri(S.id, "A4"), `IN_STOCK ${kodeB}`);
  await cocok("transfer");

  // ---- opname: sistem A1 A2 A3 A5 A6; fisik A1 A2 A5 X9 (A3 dan A6 tidak ditemukan, X9 tidak tercatat)
  const buka = async () => {
    const o = await tx((t) => createOpname(t, A.ctx, { clientKey: randomUUID(), warehouseId: g1, note: null }));
    await tx((t) => loadOpnameItems(t, A.ctx, o.id, null));
    const l = await prisma.stockDocumentLine.findFirstOrThrow({ where: { stockDocumentId: o.id, itemId: S.id } });
    return { id: o.id, line: l.id };
  };
  const hitungFisik = (o: { id: number; line: number }, serials: string[], qty = String(serials.length)) =>
    tx((t) => countOpnameLine(t, A.ctx, o.id, o.line, qty, null, serials));
  const o1 = await buka();
  await tolak("jumlah tidak sama dengan serial", () => hitungFisik(o1, ["A1"], "2"), "isi nomor seri barang yang ada");
  await tolak("serial tercatat di cabang lain", () => hitungFisik(o1, ["A4"]), "A4 tercatat di gudang lain");
  const c1 = await hitungFisik(o1, ["A1", "A2", "A5", "X9"]);
  cek("hasil hitung", `${c1.systemQty} ${c1.diff}`, "5 -1");
  // selama opname berjalan A3 terjual lewat dokumen lain: tidak boleh dikeluarkan dua kali
  await tx((t) =>
    postStockOut(t, {
      branch: A.ctx.branch,
      refType: "SALE",
      refNo: `${P}/J1`,
      date: new Date(),
      lines: [{ itemId: S.id, warehouseId: g1, qty: "1", serials: ["A3"] }],
    }),
  );
  const r1 = await tx((t) => postOpname(t, A.ctx, o1.id));
  cek("satu barang dikoreksi", r1.changed, 1);
  cek(
    "A6 keluar, X9 masuk, A3 tetap terjual",
    `${await seri(S.id, "A6")} | ${await seri(S.id, "X9")} | ${await seri(S.id, "A3")} | ${await stok(S.id, g1)}`,
    `OUT - | IN_STOCK ${P}-G1 | SOLD - | 4`,
  );
  const bukuJual = await prisma.stockMovement.findFirstOrThrow({ where: { refNo: `${P}/J1` } });
  cek(
    "nilai stok = buku + penjualan uji tanpa jurnal",
    Number(await nilaiStok(A.ctx.branch.id)) - Number(bukuJual.value),
    Number(await saldo(A.ctx.branch.id, A.akun.ITEM_PERS)),
  );
  cek("serial = stok setelah opname", (await verifySerials(prisma, [S.id])).length, 0);
  await tx((t) => voidStockDoc(t, A.ctx, "OPNAME", o1.id, "uji"));
  cek("batal opname", `${await seri(S.id, "A6")} | ${await seri(S.id, "X9")}`, `IN_STOCK ${P}-G1 | CANCELLED -`);

  // jumlah sama tetapi nomornya berbeda
  const o2 = await buka();
  const c2 = await hitungFisik(o2, ["A1", "A2", "A5", "Y1"]);
  cek("jumlah cocok walau nomor beda", c2.diff, "0");
  await tx((t) => postOpname(t, A.ctx, o2.id));
  cek(
    "nomor ditukar",
    `${await seri(S.id, "A6")} | ${await seri(S.id, "Y1")} | ${await stok(S.id, g1)}`,
    `OUT - | IN_STOCK ${P}-G1 | 4`,
  );
  const o3 = await buka();
  await hitungFisik(o3, ["A1"]);
  await tx((t) => resetOpnameLine(t, A.ctx, o3.id, o3.line));
  cek(
    "kosongkan hitungan",
    (await prisma.stockDocumentLine.findUniqueOrThrow({ where: { id: o3.line } })).systemSerials.length,
    0,
  );
  await hitungFisik(o3, []);
  await tx((t) => postOpname(t, A.ctx, o3.id));
  cek("semua hilang", await stok(S.id, g1), 0);
  const o4 = await tx((t) => createOpname(t, A.ctx, { clientKey: randomUUID(), warehouseId: g1, note: null }));
  await tx((t) => addOpnameItem(t, A.ctx, o4.id, S.dus));
  cek(
    "barang berseri dihitung per satuan dasar",
    (await prisma.stockDocumentLine.findFirstOrThrow({ where: { stockDocumentId: o4.id } })).itemUnitId,
    S.pcs,
  );
  cek(
    "akhir: serial = stok",
    (await verifySerials(prisma, [S.id])).length + (await verifyBalances(prisma, [S.id])).length,
    0,
  );
}

main()
  .finally(() => bersihkan(P))
  .then(() => console.log(hitung.gagal ? `${hitung.gagal} GAGAL` : "SEMUA LULUS"))
  .finally(() => prisma.$disconnect());
