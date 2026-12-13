// Uji nomor seri di kasir, faktur jual, retur jual, dan pembatalannya (Modul 10).
// Cabang uji UJI10J, dihapus otomatis.   npx tsx prisma/uji/test-serial-jual.ts
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { Prisma } from "../../src/generated/prisma/client";
import { localDate } from "../../src/lib/core/dates";
import { prisma } from "../../src/lib/core/prisma";
import { posSearch } from "../../src/lib/pos/pos-catalog";
import { holdSale, loadHeld, parseHold } from "../../src/lib/pos/pos-held";
import { parseSale, postSale } from "../../src/lib/pos/pos-sale";
import { voidSale } from "../../src/lib/pos/pos-void";
import { loadReceipt } from "../../src/lib/pos/receipt";
import { openShift } from "../../src/lib/pos/shift";
import { postSalesInvoice, saveSalesInvoice, voidSalesInvoice } from "../../src/lib/sales/sales-invoice";
import { loadSold, parseSalesReturn, postSalesReturn, voidSalesReturn } from "../../src/lib/sales/sales-return";
import { parseSalesDraft } from "../../src/lib/sales/sales";
import { verifySerials } from "../../src/lib/stock/serial";
import { postStockIn, verifyBalances } from "../../src/lib/stock/stock";
import { siapkanKeuangan } from "./uji-keuangan-data";
import { barangBerseri, bersihkan, cek, hitung, seri, stok, tolak, tx } from "./uji-stok-data";

const P = "UJI10J";

async function main() {
  const d = await siapkanKeuangan(P);
  const S = await barangBerseri(P);
  const { ctx, gudang } = d.A;
  const { branch } = ctx;
  const masuk = (no: string, warehouseId: number, serials: string[]) =>
    tx((t) =>
      postStockIn(t, {
        branch,
        refType: "PURCHASE",
        refNo: `${P}/${no}`,
        date: new Date(),
        lines: [{ itemId: S.id, warehouseId, qty: String(serials.length), unitCost: "60000", serials }],
      }),
    );
  await masuk("M1", gudang[0], ["A1", "A2", "A3", "A4", "A5", "A6", "A7", "A8"]);
  await masuk("M2", gudang[1], ["G2"]);
  await tx((t) => openShift(t, { branchId: branch.id, userId: ctx.userId, openingCash: new Prisma.Decimal(0) }));
  const cocok = async (nama: string) =>
    cek(
      `${nama}: serial = stok`,
      (await verifySerials(prisma, [S.id])).length + (await verifyBalances(prisma, [S.id])).length,
      0,
    );

  // ---- kasir
  const keranjang = (lines: object[], clientKey: string = randomUUID()) => ({
    clientKey,
    warehouseId: gudang[0],
    customerId: null,
    lines,
    sales: [],
    note: "",
  });
  const jual = (lines: object[], total: string, clientKey?: string) =>
    tx((t) =>
      postSale(
        t,
        { branch, userId: ctx.userId, canDiscount: false },
        parseSale({
          ...keranjang(lines, clientKey),
          payments: [{ method: "CASH", amount: total }],
          expectedTotal: total,
        }),
      ),
    );
  const satu = (serials: string[], qty = String(serials.length)) => [{ itemUnitId: S.pcs, qty, serials }];
  await tolak("kasir tanpa serial", () => jual(satu([], "1"), "100000"), "perlu 1 nomor seri, baru diisi 0");
  await tolak("kasir serial tidak terdaftar", () => jual(satu(["ZZ"]), "100000"), "ZZ tidak terdaftar");
  await tolak("kasir serial gudang lain", () => jual(satu(["G2"]), "100000"), "ada di gudang lain");
  await tolak("kasir melebihi stok serial", () => jual(satu(["A1"], "2"), "200000"), "perlu 2 nomor seri");
  const n1 = await jual(satu(["a1", "A2"]), "200000");
  cek("kasir menjual 2 serial", `${await seri(S.id, "A1")} stok ${await stok(S.id, gudang[0])}`, "SOLD - stok 6");
  await tolak("kasir: jual serial yang sudah keluar", () => jual(satu(["A1"]), "100000"), "A1 sudah terjual");
  cek(
    "struk memuat serial",
    (await loadReceipt(prisma, { ...branch, name: "x" }, n1.documentId))?.lines[0].serials?.join(),
    "A1,A2",
  );
  const dus = await jual([{ itemUnitId: S.dus, qty: "1", serials: ["A3", "A4", "A5", "A6", "A7"] }], "500000");
  cek("satu dus = 5 serial", await stok(S.id, gudang[0]), 1);
  await cocok("kasir");

  // pencarian: pindai nomor seri
  const [hit] = await posSearch("a8", gudang[0]);
  cek("pindai serial di stok", `${hit.code} ${hit.serial} ${hit.exact} ${hit.blocked}`, `${S.code} A8 true null`);
  cek("pindai serial terjual", (await posSearch("A1", gudang[0]))[0].blocked, "nomor seri A1 sudah terjual");
  cek("pindai serial gudang lain", (await posSearch("G2", gudang[0]))[0].blocked, "nomor seri G2 ada di gudang lain");

  // tahan: serial boleh belum lengkap dan tidak memesan barangnya
  const kunci = randomUUID();
  const tahan = (serials: string[], qty: string) =>
    tx((t) =>
      holdSale(t, { branch, userId: ctx.userId, canDiscount: false }, parseHold(keranjang(satu(serials, qty), kunci))),
    );
  const h = await tahan(["A8"], "2");
  const isi = await loadHeld(prisma, branch.id, ctx.userId, h.id);
  cek(
    "tahan menyimpan serial",
    `${isi?.rows[0].serials.join()} ${isi?.rows[0].useSerial} ${await seri(S.id, "A8")}`,
    `A8 true IN_STOCK ${P}-G1`,
  );
  await jual(satu(["A8"]), "100000", kunci);
  cek("ditahan lalu dibayar", await seri(S.id, "A8"), "SOLD -");

  // batal nota
  await tx((t) => voidSale(t, { branch, userId: ctx.userId }, { id: dus.documentId, reason: "uji batal" }));
  cek(
    "batal nota: serial kembali",
    `${await seri(S.id, "A5")} stok ${await stok(S.id, gudang[0])}`,
    `IN_STOCK ${P}-G1 stok 5`,
  );
  await cocok("batal nota");

  // dua kasir menjual serial yang sama bersamaan
  const serentak = await Promise.allSettled([jual(satu(["A5"]), "100000"), jual(satu(["A5"]), "100000")]);
  cek("dua kasir bersamaan: satu berhasil", serentak.filter((x) => x.status === "fulfilled").length, 1);
  await cocok("bersamaan");

  // ---- faktur jual
  const jc = d.jualCtx(d.A);
  const simpan = (lines: object[], id: number | null = null) =>
    tx((t) =>
      saveSalesInvoice(t, jc, {
        id,
        clientKey: randomUUID(),
        orderId: null,
        dueDate: null,
        input: parseSalesDraft({
          customerId: d.pelanggan,
          warehouseId: gudang[0],
          date: localDate(new Date(), branch.timezone),
          taxMode: "NONE",
          otherCost: "0",
          lines,
        }),
      }),
    );
  const posting = (id: number) =>
    tx((t) => postSalesInvoice(t, jc, { id, deposit: "0", payment: null, overrideCredit: false }));
  const f = await simpan(satu(["A3"], "2"));
  await tolak("posting faktur belum lengkap", () => posting(f.id), "perlu 2 nomor seri, baru diisi 1");
  await simpan(satu(["A3", "A4"], "2"), f.id);
  await posting(f.id);
  cek("faktur terposting", await seri(S.id, "A3"), "SOLD -");

  // ---- retur jual dari faktur dan nota
  const retur = async (id: number, serials: string[], uang: string | null, qty = String(serials.length)) => {
    const sold = await loadSold(prisma, branch.id, id);
    return tx((t) =>
      postSalesReturn(
        t,
        ctx,
        parseSalesReturn({
          clientKey: randomUUID(),
          invoiceId: id,
          lines: [{ sourceLineId: sold.lines[0].id, qty, serials }],
        }),
        uang ? { method: "CASH", bankId: null, reference: null, amount: uang } : null,
      ),
    );
  };
  await tolak("retur serial dari penjualan lain", () => retur(f.id, ["A1"], null), "A1 bukan dari baris penjualan ini");
  await tolak("retur tanpa serial", () => retur(f.id, [], null, "1"), "perlu 1 nomor seri");
  const r1 = await retur(f.id, ["A3"], null);
  cek("retur faktur", await seri(S.id, "A3"), `IN_STOCK ${P}-G1`);
  cek("sisa yang bisa diretur", (await loadSold(prisma, branch.id, f.id)).lines[0].serials.join(), "A4");
  await tolak("retur serial yang sama dua kali", () => retur(f.id, ["A3"], null), "sudah diretur");
  await retur(n1.documentId, ["A2"], "100000");
  cek("retur nota kasir", await seri(S.id, "A2"), `IN_STOCK ${P}-G1`);
  await cocok("retur");
  await tolak(
    "batal nota yang punya retur",
    () => tx((t) => voidSale(t, { branch, userId: ctx.userId }, { id: n1.documentId, reason: "uji batal" })),
    "sudah punya retur",
  );
  await tx((t) => voidSalesReturn(t, ctx, r1.id, "uji batal"));
  cek("batal retur: terjual lagi", await seri(S.id, "A3"), "SOLD -");
  const r2 = await retur(f.id, ["A3"], null);
  await jual(satu(["A3"]), "100000");
  await tolak(
    "batal retur setelah dijual lagi",
    () => tx((t) => voidSalesReturn(t, ctx, r2.id, "uji batal")),
    "A3 sudah dipakai",
  );
  await cocok("batal retur");
  const g = await simpan(satu(["A2"]));
  await posting(g.id);
  await tx((t) => voidSalesInvoice(t, jc, g.id, "uji batal"));
  cek("batal faktur", await seri(S.id, "A2"), `IN_STOCK ${P}-G1`);
  await cocok("batal faktur");

  // ---- rakitan berisi barang berseri ditolak
  const rakitan = await prisma.item.create({
    data: {
      code: `${P}-R`,
      name: "Rakitan",
      type: "ASSEMBLY",
      units: { create: [{ unitId: d.pcs, conversion: "1", prices: { create: { price: "1000" } } }] },
      components: { create: [{ componentId: S.id, qty: "1" }] },
    },
    include: { units: true },
  });
  await tolak(
    "rakitan dengan komponen berseri",
    () => jual([{ itemUnitId: rakitan.units[0].id, qty: "1" }], "1000"),
    "rakitannya belum bisa dijual",
  );
  await prisma.assemblyPart.deleteMany({ where: { assemblyId: rakitan.id } });
}

main()
  .finally(() => bersihkan(P))
  .then(() => console.log(hitung.gagal ? `${hitung.gagal} GAGAL` : "SEMUA LULUS"))
  .finally(() => prisma.$disconnect());
