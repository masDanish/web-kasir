// Uji faktur penjualan yang dibayar dengan beberapa cara sekaligus. Cabang uji UJICAMPUR, dihapus otomatis.
//   npx tsx prisma/uji/test-bayar-campuran.ts
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { Prisma } from "../../src/generated/prisma/client";
import { localDate } from "../../src/lib/core/dates";
import { prisma } from "../../src/lib/core/prisma";
import { receivableOf } from "../../src/lib/sales/receivable";
import { parseSalesDraft } from "../../src/lib/sales/sales";
import {
  parseSaleMoney,
  postSalesInvoice,
  saveSalesInvoice,
  voidSalesInvoice,
} from "../../src/lib/sales/sales-invoice";
import { beli, siapkanKeuangan } from "./uji-keuangan-data";
import { bersihkan, cek, hitung, saldo, tolak, tx } from "./uji-stok-data";

const P = "UJICAMPUR";

async function main() {
  await bersihkan(P);
  const d = await siapkanKeuangan(P);
  const c = d.A;
  const ctx = d.jualCtx(c);
  await beli(d, c, "10000");
  const dompet = await prisma.eMoneyProduct.create({ data: { name: `${P} Dompet`, accountId: d.modal } });
  const draf = (storeCost = "0") =>
    tx((t) =>
      saveSalesInvoice(t, ctx, {
        id: null,
        clientKey: randomUUID(),
        orderId: null,
        dueDate: null,
        input: parseSalesDraft({
          customerId: d.pelanggan,
          warehouseId: c.gudang[0],
          date: localDate(new Date(), c.ctx.branch.timezone),
          taxMode: "NONE",
          otherCost: "0",
          storeCost,
          lines: [{ itemUnitId: d.barang[0].pcs, qty: "5", price: "20000", discount: "0" }],
        }),
      }),
    );
  const bayar = [
    { method: "CASH", amount: "30000" },
    { method: "DEBIT_CARD", bankId: d.bank, amount: "25000", reference: "EDC-1" },
    { method: "EMONEY", eMoneyId: dompet.id, bankId: null, amount: "15000" },
  ];
  const post = (id: number, raw: unknown) =>
    tx((t) => postSalesInvoice(t, ctx, { id, deposit: "0", payment: parseSaleMoney(raw), overrideCredit: false }));
  const f = await draf();
  await tolak(
    "jumlah semuanya melebihi tagihan",
    () => post(f.id, [...bayar, { method: "CASH", amount: "30001" }]),
    "Paling banyak 100000.00",
  );
  await tolak("e-money tanpa produk", () => post(f.id, [{ method: "EMONEY", amount: "1" }]), "Pilih produk");
  await tolak(
    "BG tidak bisa di sini",
    () => post(f.id, [{ method: "GIRO", bankId: d.bank, amount: "1" }]),
    "tidak dikenal",
  );
  await tolak("bukan daftar", () => post(f.id, null), "tidak valid");
  await tolak("jumlah nol", () => post(f.id, [{ method: "CASH", amount: "0" }]), "lebih dari 0");

  const akun = () =>
    Promise.all(
      [c.akun.JUAL_TUNAI, d.rekening, d.modal, c.akun.JUAL_KREDIT].map((x) => saldo(c.ctx.branch.id, x)),
    ).then((x) => x.map((v) => new Prisma.Decimal(v).toString()).join(" "));
  const awal = await akun();
  await post(f.id, bayar);
  cek("tunai, bank, e-money, dan piutang", `${awal} -> ${await akun()}`, "0 0 0 0 -> 30000 25000 15000 30000");
  cek("sisa piutang", (await receivableOf(prisma, f.id)).balance.toString(), "30000");
  const p = await prisma.payment.findMany({
    where: { branchId: c.ctx.branch.id, direction: "IN" },
    orderBy: { id: "asc" },
  });
  cek("nomor tiap pembayaran", p.map((x) => x.number.slice(f.number.length)).join(" "), "-1 -2 -3");
  await tx((t) => voidSalesInvoice(t, ctx, f.id, "uji"));
  cek("pembatalan mengembalikan semuanya", await akun(), awal);
  const k = await prisma.payment.findMany({
    where: { branchId: c.ctx.branch.id, direction: "OUT" },
    orderBy: { id: "asc" },
  });
  cek(
    "uang kembali lewat cara yang sama",
    k.map((x) => `${x.number.slice(f.number.length)} ${x.method} ${x.amount}`).join(", "),
    "-V1 CASH 30000, -V2 DEBIT_CARD 25000, -V3 EMONEY 15000",
  );
  const g = await draf();
  await post(g.id, []);
  cek("tanpa pembayaran = semuanya piutang", (await receivableOf(prisma, g.id)).balance.toString(), "100000");

  // produk e-money tanpa akun memakai "Pembayaran E-Money" (JUAL_EMONEY) di Setting Perkiraan
  const tanpaAkun = await prisma.eMoneyProduct.create({ data: { name: `${P} Tanpa Akun` } });
  const e = await draf();
  const viaSetting = [{ method: "EMONEY", eMoneyId: tanpaAkun.id, bankId: null, amount: "40000" }];
  await tolak("JUAL_EMONEY belum diatur", () => post(e.id, viaSetting), "JUAL_EMONEY");
  await prisma.accountMapping.create({
    data: { branchId: c.ctx.branch.id, key: "JUAL_EMONEY", accountId: d.rekening },
  });
  const rek = await saldo(c.ctx.branch.id, d.rekening);
  await post(e.id, viaSetting);
  cek(
    "e-money tanpa akun masuk ke akun Setting Perkiraan",
    new Prisma.Decimal(await saldo(c.ctx.branch.id, d.rekening)).sub(rek).toString(),
    "40000",
  );
  await tx((t) => voidSalesInvoice(t, ctx, e.id, "uji"));

  // biaya yang ditanggung toko: total dan piutang tetap, dijurnal dari JUAL_BIAYA ke BIAYA_POTONG
  await tolak("biaya toko minus", () => draf("-1"), "tidak valid");
  const h = await draf("7500.50");
  await tolak("akun BIAYA_POTONG belum diatur", () => post(h.id, []), "BIAYA_POTONG");
  await prisma.accountMapping.create({
    data: { branchId: c.ctx.branch.id, key: "BIAYA_POTONG", accountId: c.akun.JUAL_TUNAI },
  });
  const biaya = async () =>
    `${await saldo(c.ctx.branch.id, c.akun.JUAL_BIAYA)} ${await saldo(c.ctx.branch.id, c.akun.JUAL_TUNAI)}`;
  await post(h.id, []);
  cek("total tidak bertambah", (await receivableOf(prisma, h.id)).balance.toString(), "100000");
  cek("jurnal biaya toko", await biaya(), "7500.50 -7500.50");
  await tx((t) => voidSalesInvoice(t, ctx, h.id, "uji"));
  cek("pembatalan membalik biaya toko", await biaya(), "0.00 0.00");
}

main()
  .catch((e) => {
    hitung.gagal++;
    console.error(e);
  })
  .finally(async () => {
    await bersihkan(P);
    await prisma.eMoneyProduct.deleteMany({ where: { name: { startsWith: P } } });
    await prisma.account.deleteMany({ where: { code: { startsWith: `${P}-` } } });
    await prisma.$disconnect();
    console.log(hitung.gagal ? `${hitung.gagal} GAGAL` : "SEMUA LULUS");
    process.exitCode = hitung.gagal ? 1 : 0;
  });
