// Alur kerja lengkap di dua cabang lewat layanan yang sama dengan layar, di atas data awal dan data contoh.
// Dipakai test-alur (angka laporan) dan uji-akses (dokumen milik cabang lain).
import { randomUUID } from "node:crypto";
import type { Prisma } from "../../src/generated/prisma/client";
import { parseCash, postCash } from "../../src/lib/accounting/cash";
import { parseManual, postManual } from "../../src/lib/accounting/manual-journal";
import {
  parseOpening,
  parseOpeningDebt,
  postOpeningDebt,
  saveAccountOpening,
} from "../../src/lib/accounting/opening-balance";
import { parseSettlement, postSettlement, type Side } from "../../src/lib/accounting/settlement";
import { localDate } from "../../src/lib/core/dates";
import { prisma } from "../../src/lib/core/prisma";
import { adjustPoints, savePointRule } from "../../src/lib/points/points";
import { parseRedeem, postRedeem, saveReward } from "../../src/lib/points/redeem";
import { parseSale, postSale } from "../../src/lib/pos/pos-sale";
import { voidSale } from "../../src/lib/pos/pos-void";
import { openShift, readMoney } from "../../src/lib/pos/shift";
import { parseDraft, parseMoneyInput } from "../../src/lib/purchase/purchase";
import { postInvoice, saveInvoice } from "../../src/lib/purchase/purchase-invoice";
import { moveDeposit, postOrder, saveOrder } from "../../src/lib/purchase/purchase-order";
import { parseReturn, postReturn } from "../../src/lib/purchase/purchase-return";
import { parseSalesDraft } from "../../src/lib/sales/sales";
import { postSalesInvoice, saveSalesInvoice } from "../../src/lib/sales/sales-invoice";
import { moveSalesDeposit, postSalesOrder, saveSalesOrder } from "../../src/lib/sales/sales-order";
import { parseSalesReturn, postSalesReturn } from "../../src/lib/sales/sales-return";
import { parseStockDraft, postItemIn, postItemOut, saveStockDraft, type FormType } from "../../src/lib/stock/stock-doc";
import { addOpnameItem, countOpnameLine, createOpname, postOpname } from "../../src/lib/stock/stock-opname";
import { postTransfer, receiveTransfer } from "../../src/lib/stock/stock-send";

type Tx = Prisma.TransactionClient;
const tx = <T>(fn: (t: Tx) => Promise<T>) => prisma.$transaction(fn, { timeout: 30_000, maxWait: 10_000 });
const tunai = (amount: string) => parseMoneyInput({ method: "CASH", amount });
const key = () => randomUUID();

export type Alur = Awaited<ReturnType<typeof isiAlur>>;

/** Isi alur. Angka yang diharapkan ada di test-alur.ts; mengubah jumlah di sini harus diikuti di sana. */
export async function isiAlur() {
  const [utama, kedua] = await prisma.branch.findMany({ orderBy: { id: "asc" } });
  const admin = await prisma.user.findFirstOrThrow({ where: { username: "admin" } });
  const role = await prisma.role.create({ data: { name: "Petugas Cabang Kedua", permissions: ["*"] } });
  const petugas = await prisma.user.create({
    data: { username: "petugas2", passwordHash: "-", roleId: role.id, branches: { create: { branchId: kedua.id } } },
  });
  const cab = (b: typeof utama) => ({ id: b.id, code: b.code, timezone: b.timezone });
  const A = { branch: cab(utama), userId: admin.id, canPrice: true };
  const B = { branch: cab(kedua), userId: petugas.id, canPrice: true };
  const gudang = async (code: string) => (await prisma.warehouse.findUniqueOrThrow({ where: { code } })).id;
  const [gA, gB] = [await gudang("GD"), await gudang("CTHG3")];
  const akun = async (code: string) => (await prisma.account.findUniqueOrThrow({ where: { code } })).id;
  const unit = async (code: string) =>
    (await prisma.itemUnit.findFirstOrThrow({ where: { item: { code }, conversion: 1 } })).id;
  const [grosir, minuman] = await Promise.all(
    ["CTHV2", "CTHV1"].map((code) => prisma.supplier.findUniqueOrThrow({ where: { code } })),
  );
  const [makmur, sari, berkah] = await Promise.all(
    ["CTHP1", "CTHP2", "CTHP3"].map((code) => prisma.customer.findUniqueOrThrow({ where: { code } })),
  );
  const bank = await prisma.bank.findFirstOrThrow({ where: { name: "Bank Contoh" } });
  const date = localDate(new Date(), utama.timezone);

  // 1. item baru
  const pcs = await prisma.unit.findFirstOrThrow({ where: { name: "pcs" } });
  const item = await prisma.item.create({
    data: {
      code: "ALUR1",
      name: "Payung Lipat",
      units: {
        create: { unitId: pcs.id, conversion: "1", barcode: "2000000009001", prices: { create: { price: "10000" } } },
      },
    },
    include: { units: true },
  });
  const u = item.units[0].id;

  // 2. saldo awal cabang utama
  const opening = (ctx: typeof A, accountId: number, debit: string) =>
    tx((t) =>
      saveAccountOpening(t, ctx, parseOpening({ clientKey: key(), date, seen: null, lines: [{ accountId, debit }] })),
    );
  await opening(A, await akun("1100"), "5000000");
  const lama = (side: Side, partyId: number, externalNo: string, total: string) =>
    tx((t) =>
      postOpeningDebt(t, A, side, parseOpeningDebt({ clientKey: key(), partyId, externalNo, date, total }, side)),
    );
  const hutangLama = await lama("hutang", minuman.id, "LAMA-1", "750000");
  const piutangLama = await lama("piutang", makmur.id, "LAMA-2", "300000");

  // 3. beli: pesanan 100, DP 100.000, datang 60, retur 10, bayar 100.000 dengan potongan 5.000
  type Baris = { itemUnitId: number; qty: string; price: string; sourceLineId?: number };
  const beli = (warehouseId: number, supplierId: number, lines: Baris[]) =>
    parseDraft({ supplierId, warehouseId, date, lines, taxMode: "NONE", otherCost: "0" });
  const po = await tx((t) =>
    saveOrder(t, A, {
      id: null,
      clientKey: key(),
      input: beli(gA, grosir.id, [{ itemUnitId: u, qty: "100", price: "6000" }]),
    }),
  );
  await tx((t) => postOrder(t, A, po.id));
  await tx((t) => moveDeposit(t, A, { id: po.id, kind: "PAY", money: tunai("100000"), seenBalance: "0" }));
  const barisDari = async (documentId: number) =>
    (await prisma.documentLine.findFirstOrThrow({ where: { documentId }, orderBy: { lineNo: "asc" } })).id;
  const faktur = async (
    ctx: typeof A,
    orderId: number | null,
    input: ReturnType<typeof beli>,
    deposit: string,
    bayar: string | null,
  ) => {
    const d = await tx((t) => saveInvoice(t, ctx, { id: null, clientKey: key(), orderId, dueDate: null, input }));
    await tx((t) => postInvoice(t, ctx, { id: d.id, deposit, payment: bayar === null ? null : tunai(bayar) }));
    return d;
  };
  const fakturBeli = await faktur(
    A,
    po.id,
    beli(gA, grosir.id, [{ itemUnitId: u, qty: "60", price: "6000", sourceLineId: await barisDari(po.id) }]),
    "100000",
    "60000",
  );
  const fakturBeliBaris = await barisDari(fakturBeli.id);
  const returBeli = await tx((t) =>
    postReturn(
      t,
      A,
      parseReturn({
        clientKey: key(),
        invoiceId: fakturBeli.id,
        warehouseId: gA,
        lines: [{ sourceLineId: fakturBeliBaris, qty: "10" }],
      }),
      null,
    ),
  );
  const lunasi = (side: Side, partyId: number, documentId: number, amount: string, discount = "0") =>
    tx((t) =>
      postSettlement(
        t,
        A,
        side,
        parseSettlement(
          {
            clientKey: key(),
            partyId,
            date,
            money: { method: "CASH", amount },
            lines: [{ documentId, amount, discount }],
          },
          side,
        ),
      ),
    );
  const bayarHutang = await lunasi("hutang", grosir.id, fakturBeli.id, "100000", "5000");

  // 4. kasir: 5 terjual, satu nota lagi dibatalkan
  const kasir = async (ctx: typeof A, warehouseId: number, qty: string, total: string, uang: string) =>
    tx((t) =>
      postSale(
        t,
        { branch: ctx.branch, userId: ctx.userId, canDiscount: false },
        parseSale({
          clientKey: key(),
          warehouseId,
          expectedTotal: total,
          payments: [{ method: "CASH", amount: uang }],
          lines: [{ itemUnitId: u, qty }],
        }),
      ),
    );
  const shift = (ctx: typeof A) =>
    tx((t) =>
      openShift(t, { branchId: ctx.branch.id, userId: ctx.userId, openingCash: readMoney("100000", "Modal awal") }),
    );
  const shiftA = await shift(A);
  const nota = await kasir(A, gA, "5", "50000", "100000");
  const notaBatal = await kasir(A, gA, "2", "20000", "20000");
  await tx((t) =>
    voidSale(t, { branch: A.branch, userId: A.userId }, { id: notaBatal.documentId, reason: "salah barang" }),
  );

  // 5. jual: pesanan 20, DP 50.000, dikirim semua secara kredit, retur 5, dibayar 60.000
  const jual = (
    warehouseId: number,
    customerId: number,
    lines: { itemUnitId: number; qty: string; sourceLineId?: number }[],
  ) =>
    parseSalesDraft({
      customerId,
      warehouseId,
      date,
      lines,
      discount: "",
      otherCost: "0",
      taxMode: "NONE",
      note: "",
      sales: [],
    });
  const so = await tx((t) =>
    saveSalesOrder(t, A, { id: null, clientKey: key(), input: jual(gA, berkah.id, [{ itemUnitId: u, qty: "20" }]) }),
  );
  await tx((t) => postSalesOrder(t, A, so.id));
  await tx((t) => moveSalesDeposit(t, A, { id: so.id, kind: "PAY", money: tunai("50000"), seenBalance: "0" }));
  const kirim = async (
    ctx: typeof A,
    orderId: number | null,
    input: ReturnType<typeof jual>,
    deposit: string,
    payment: ReturnType<typeof tunai> | null,
  ) => {
    const d = await tx((t) => saveSalesInvoice(t, ctx, { id: null, clientKey: key(), orderId, dueDate: null, input }));
    await tx((t) => postSalesInvoice(t, ctx, { id: d.id, deposit, payment, overrideCredit: false }));
    return d;
  };
  const fakturJual = await kirim(
    A,
    so.id,
    jual(gA, berkah.id, [{ itemUnitId: u, qty: "20", sourceLineId: await barisDari(so.id) }]),
    "50000",
    null,
  );
  const fakturJualBaris = await barisDari(fakturJual.id);
  const returJual = await tx((t) =>
    postSalesReturn(
      t,
      A,
      parseSalesReturn({
        clientKey: key(),
        invoiceId: fakturJual.id,
        lines: [{ sourceLineId: fakturJualBaris, qty: "5" }],
      }),
      null,
    ),
  );
  const bayarPiutang = await lunasi("piutang", berkah.id, fakturJual.id, "60000");

  // 6. persediaan: kirim 10 ke cabang kedua, keluar 1, masuk 2, opname kurang 1
  const stok = (type: FormType, lines: { itemUnitId: number; qty: string; cost?: string }[], toWarehouseId?: number) =>
    tx((t) =>
      saveStockDraft(t, A, type, {
        id: null,
        clientKey: key(),
        input: parseStockDraft({ warehouseId: gA, toWarehouseId, date, note: "alur", lines }, type),
      }),
    );
  const transfer = await stok("TRANSFER", [{ itemUnitId: u, qty: "10" }], gB);
  await tx((t) => postTransfer(t, A, transfer.id));
  await tx((t) => receiveTransfer(t, B, transfer.id));
  const keluar = await stok("ITEM_OUT", [{ itemUnitId: u, qty: "1" }]);
  await tx((t) => postItemOut(t, A, keluar.id));
  const masuk = await stok("ITEM_IN", [{ itemUnitId: u, qty: "2", cost: "7000" }]);
  await tx((t) => postItemIn(t, A, masuk.id));
  const opname = await tx((t) => createOpname(t, A, { clientKey: key(), warehouseId: gA, note: "alur" }));
  await tx((t) => addOpnameItem(t, A, opname.id, u));
  const lembar = await prisma.stockDocumentLine.findFirstOrThrow({ where: { stockDocumentId: opname.id } });
  await tx((t) => countOpnameLine(t, A, opname.id, lembar.id, "20"));
  await tx((t) => postOpname(t, A, opname.id));

  // 7. poin: saldo 50, ditukar 2 buku
  await tx((t) => savePointRule(t, { active: true, earnPer: "10000", payValue: "100" }));
  const buku = await unit("CTH010");
  await tx((t) => saveReward(t, { itemUnitId: buku, points: 20 }));
  await tx((t) => adjustPoints(t, A, { clientKey: key(), customerId: sari.id, points: 50, note: "saldo awal poin" }));
  const tukar = await tx((t) =>
    postRedeem(
      t,
      A,
      parseRedeem({
        clientKey: key(),
        customerId: sari.id,
        warehouseId: gA,
        expectedPoints: 40,
        lines: [{ itemUnitId: buku, qty: 2 }],
      }),
    ),
  );

  // 8. kas dan jurnal manual
  const kas = async (type: "IN" | "OUT" | "TRANSFER", dari: string, ke: string, amount: string) => {
    const input = parseCash(
      {
        clientKey: key(),
        date,
        accountId: await akun(dari),
        note: "alur",
        lines: [{ accountId: await akun(ke), amount }],
      },
      type,
    );
    return tx((t) => postCash(t, A, type, input));
  };
  const kasKeluar = await kas("OUT", "1100", "5401", "25000");
  const kasMasuk = await kas("IN", "1100", "4201", "50000");
  const kasTransfer = await kas("TRANSFER", "1100", "1102", "1000000");
  const manual = parseManual({
    clientKey: key(),
    date,
    note: "gaji",
    lines: [
      { accountId: await akun("5402"), debit: "100000" },
      { accountId: await akun("1100"), credit: "100000" },
    ],
  });
  const jurnal = await tx((t) => postManual(t, A, manual));

  // 9. cabang kedua: kasir 4, beli kredit 26.000, jual 3 lewat transfer
  await opening(B, await akun("1100"), "2000000");
  await shift(B);
  await kasir(B, gB, "4", "40000", "40000");
  const air = { itemUnitId: await unit("CTH001"), qty: "10", price: "2600" };
  await faktur(B, null, beli(gB, minuman.id, [air]), "0", null);
  const transferBank = parseMoneyInput({ method: "TRANSFER", bankId: bank.id, amount: "30000" });
  await kirim(B, null, jual(gB, sari.id, [{ itemUnitId: u, qty: "3" }]), "0", transferBank);

  const saldoAwalItem = await prisma.stockDocument.findFirstOrThrow({ where: { type: "OPENING" } });
  return {
    A,
    B,
    gudang: { A: gA, B: gB },
    item: item.id,
    unit: u,
    tanggal: date,
    /** dokumen milik cabang utama, menurut alamat halaman rinciannya */
    dokumen: {
      "pembelian/pesanan": po.id,
      "pembelian/faktur": fakturBeli.id,
      "pembelian/retur": returBeli.id,
      "pembelian/pembayaran": bayarHutang.id,
      "penjualan/pesanan": so.id,
      "penjualan/faktur": fakturJual.id,
      "penjualan/retur": returJual.id,
      "penjualan/pembayaran": bayarPiutang.id,
      "kasir/nota": nota.documentId,
      "kasir/struk": nota.documentId,
      "kasir/shift": shiftA.id,
      "persediaan/keluar": keluar.id,
      "persediaan/masuk": masuk.id,
      "persediaan/opname": opname.id,
      "persediaan/transfer": transfer.id,
      "poin/tukar": tukar.id,
      "kas/keluar": kasKeluar.id,
      "kas/masuk": kasMasuk.id,
      "kas/transfer": kasTransfer.id,
      "saldo-awal": saldoAwalItem.id,
      "saldo-awal/hutang": hutangLama.id,
      "saldo-awal/piutang": piutangLama.id,
      jurnal: jurnal.id,
    } as Record<string, number>,
  };
}
