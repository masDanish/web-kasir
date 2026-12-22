// Uji gabungan acak penjualan, Modul 7 Tugas 6: pesanan jual, DP, faktur, limit kredit, nota kasir, retur jual, pembelian, retur beli,
// dan semua pembatalannya berjalan campur aduk, sebagian bersamaan. Yang diperiksa adalah kecocokan antara dokumen, stok, dan buku besar.
// Cabang uji UJI8J, dihapus otomatis.   npx tsx prisma/uji/test-jual-acak.ts [jumlah langkah] [benih]
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { Prisma } from "../../src/generated/prisma/client";
import { JournalError } from "../../src/lib/accounting/journal";
import { localDate } from "../../src/lib/core/dates";
import { PosError } from "../../src/lib/pos/pos-pricing";
import { parseSale, postSale } from "../../src/lib/pos/pos-sale";
import { voidSale } from "../../src/lib/pos/pos-void";
import { prisma } from "../../src/lib/core/prisma";
import { parseDraft, parseMoneyInput, PurchaseError, type PurchaseCtx } from "../../src/lib/purchase/purchase";
import { postInvoice, saveInvoice, voidInvoice } from "../../src/lib/purchase/purchase-invoice";
import {
  loadReturnable,
  parseReturn,
  postReturn,
  quoteReturn,
  voidReturn,
} from "../../src/lib/purchase/purchase-return";
import { CreditLimitError, customerReceivable, receivableOf } from "../../src/lib/sales/receivable";
import { parseSalesDraft, type SalesCtx } from "../../src/lib/sales/sales";
import { priceSale } from "../../src/lib/sales/sales-pricing";
import { openBills } from "../../src/lib/accounting/settlement";
import { postSalesInvoice, saveSalesInvoice, voidSalesInvoice } from "../../src/lib/sales/sales-invoice";
import {
  closeSalesOrder,
  moveSalesDeposit,
  postSalesOrder,
  salesDepositOf,
  saveSalesOrder,
  voidSalesOrder,
} from "../../src/lib/sales/sales-order";
import {
  loadSold,
  parseFreeSalesReturn,
  parseSalesReturn,
  postFreeSalesReturn,
  postSalesReturn,
  quoteSalesReturn,
  voidSalesReturn,
} from "../../src/lib/sales/sales-return";
import { orderState } from "../../src/lib/purchase/orders";
import { openShift } from "../../src/lib/pos/shift";
import { addDays } from "../../src/lib/stock/stock-card";
import { StockError, verifyBalances, verifyLayers } from "../../src/lib/stock/stock";
import {
  bukuTidakCocok,
  duaBulan,
  konteks,
  labaNeracaTidakCocok,
  laporanBeliTidakCocok,
  laporanJualTidakCocok,
  tagihanTidakCocok,
} from "./periksa-laporan";
import { netTidakCocok } from "./periksa-net";

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;
type Tx = Prisma.TransactionClient;
const LANGKAH = Number(process.argv[2] ?? 240);
const BENIH = Number(process.argv[3] ?? 20261219);
let gagal = 0;
function cek(nama: string, hasil: unknown, harapan: unknown) {
  const ok = String(hasil) === String(harapan);
  if (!ok) gagal++;
  console.log(`${ok ? "OK   " : "GAGAL"} ${nama}: ${hasil}${ok ? "" : ` (seharusnya ${harapan})`}`);
}
let s = BENIH;
const acak = () => {
  s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const bulat = (a: number, b: number) => a + Math.floor(acak() * (b - a + 1));
const pilih = <T>(x: readonly T[]): T => x[Math.floor(acak() * x.length)];

async function bersihkan() {
  const branch = { code: "UJI8J" };
  const item = { code: { startsWith: "UJI8J" } };
  const document = { branch };
  await prisma.depositUsage.deleteMany({ where: { orderDocument: { branch } } });
  await prisma.returnOffset.deleteMany({ where: { returnDocument: { branch } } });
  await prisma.paymentAllocation.deleteMany({ where: { payment: { branch } } });
  await prisma.payment.deleteMany({ where: { branch } });
  await prisma.documentLineComponent.deleteMany({ where: { documentLine: { document } } });
  // aturan poin di database yang dipakai bisa aktif, jadi penjualan uji ikut mendapat poin
  await prisma.pointMovement.deleteMany({ where: { branch, reversesId: { not: null } } });
  await prisma.pointMovement.deleteMany({ where: { branch } });
  await prisma.documentSales.deleteMany({ where: { document } });
  await prisma.documentLine.deleteMany({ where: { document } });
  await prisma.document.deleteMany({ where: { branch } });
  await prisma.cashDrawerEntry.deleteMany({ where: { shift: { branch } } });
  await prisma.cashierShift.deleteMany({ where: { branch } });
  await prisma.journalLine.deleteMany({ where: { journal: { branch } } });
  await prisma.journal.deleteMany({ where: { branch, reversesId: { not: null } } });
  await prisma.journal.deleteMany({ where: { branch } });
  const refs = await prisma.stockMovement.findMany({
    where: { item },
    select: { refType: true, refNo: true },
    distinct: ["refType", "refNo"],
  });
  for (const r of refs) await prisma.stockPosting.deleteMany({ where: r });
  await prisma.stockLayerUsage.deleteMany({ where: { movement: { item } } });
  await prisma.stockMovement.deleteMany({ where: { item } });
  await prisma.stockLayer.deleteMany({ where: { item } });
  await prisma.stockBalance.deleteMany({ where: { item } });
  await prisma.assemblyPart.deleteMany({ where: { assembly: item } });
  await prisma.itemPrice.deleteMany({ where: { itemUnit: { item } } });
  await prisma.itemUnit.deleteMany({ where: { item } });
  await prisma.item.deleteMany({ where: item });
  await prisma.unit.deleteMany({ where: { name: { startsWith: "UJI8J" } } });
  await prisma.customer.deleteMany({ where: { code: { startsWith: "UJI8J" } } });
  await prisma.salesperson.deleteMany({ where: { code: { startsWith: "UJI8J" } } });
  await prisma.supplier.deleteMany({ where: { code: { startsWith: "UJI8J" } } });
  await prisma.bank.deleteMany({ where: { name: { startsWith: "UJI8J" } } });
  await prisma.accountMapping.deleteMany({ where: { branch } });
  await prisma.account.deleteMany({ where: { code: { startsWith: "UJI8J" } } });
  await prisma.numberSequence.deleteMany({ where: { branch } });
  await prisma.warehouse.deleteMany({ where: { branch } });
  await prisma.user.deleteMany({ where: { username: "uji8ja" } });
  await prisma.role.deleteMany({ where: { name: "UJI8J" } });
  await prisma.branch.deleteMany({ where: branch });
}

async function main() {
  await bersihkan();
  const cab = await prisma.branch.create({ data: { code: "UJI8J", name: "Cabang uji" } });
  const gudang: number[] = [];
  for (const k of ["1", "2"])
    gudang.push(
      (await prisma.warehouse.create({ data: { code: `UJI8J-G${k}`, name: `Gudang ${k}`, branchId: cab.id } })).id,
    );
  const role = await prisma.role.create({ data: { name: "UJI8J", permissions: [] } });
  const user = await prisma.user.create({ data: { username: "uji8ja", passwordHash: "-", roleId: role.id } });
  const akun: Record<string, number> = {};
  const KUNCI = [
    "SO_KAS",
    "SO_DP",
    "JUAL_TUNAI",
    "JUAL_KREDIT",
    "JUAL_DEBIT",
    "JUAL_POT",
    "JUAL_PAJAK",
    "JUAL_BIAYA",
    "JUAL_KOMISI",
    "RJ_TUNAI",
    "RJ_POT",
    "RJ_PAJAK",
    "RJ_KOMISI",
    "BELI_TUNAI",
    "BELI_KREDIT",
    "BELI_PAJAK",
    "RB_TUNAI",
    "RB_PAJAK",
    "ITEM_PERS",
    "ITEM_HPP",
    "ITEM_JUAL",
    "ITEM_JASA",
    "KSR_TUNAI",
    "KSR_POT",
    "KSR_PAJAK",
    "KSR_KOMISI",
  ];
  for (const k of [...KUNCI, "BANK"]) {
    akun[k] = (await prisma.account.create({ data: { code: `UJI8J-${k}`, name: k, type: "ASSET" } })).id;
    if (k !== "BANK") await prisma.accountMapping.create({ data: { branchId: cab.id, key: k, accountId: akun[k] } });
  }
  for (const [key, sama] of [
    ["RB_KREDIT", "BELI_KREDIT"],
    ["RJ_KREDIT", "JUAL_KREDIT"],
  ])
    await prisma.accountMapping.create({ data: { branchId: cab.id, key, accountId: akun[sama] } });
  const bank = await prisma.bank.create({ data: { name: "UJI8J-bank", debitAccountId: akun.BANK } });
  const supplier: number[] = [];
  for (const k of ["1", "2"])
    supplier.push(
      (await prisma.supplier.create({ data: { code: `UJI8J-S${k}`, name: `Supplier ${k}`, creditDays: 14 } })).id,
    );
  const pelanggan: number[] = [];
  for (const [k, creditLimit] of [
    ["1", "3000000"],
    ["2", "800000"],
    ["3", "0"],
  ])
    pelanggan.push(
      (
        await prisma.customer.create({
          data: { code: `UJI8J-P${k}`, name: `Pelanggan ${k}`, creditLimit, creditDays: 14 },
        })
      ).id,
    );
  const sales: number[] = [];
  const sistem = [
    { commissionSystem: "INVOICE_TOTAL", commissionRate: "1" },
    { commissionSystem: "SALE_PRICE", commissionRate: "2" },
    { commissionSystem: "SALE_PRICE", commissionByAmount: true, commissionAmount: "750" },
    { commissionSystem: "ITEM" },
  ] as const;
  for (const [i, s] of sistem.entries())
    sales.push(
      (
        await prisma.salesperson.create({
          data: { code: `UJI8J-N${i + 1}`, name: `Sales ${i + 1}`, ...s },
        })
      ).id,
    );
  const pcs = await prisma.unit.create({ data: { name: "UJI8J-pcs" } });
  const dus = await prisma.unit.create({ data: { name: "UJI8J-dus" } });
  const barang: { id: number; pcs: number; dus: number; isi: number }[] = [];
  for (const [k, isi, type] of [
    ["A", 12, "GOODS"],
    ["B", 24, "GOODS"],
    ["C", 7, "GOODS"],
    ["J", 2, "SERVICE"],
  ] as const) {
    const it = await prisma.item.create({
      data: {
        code: `UJI8J-${k}`,
        name: k,
        type,
        costPrice: "900",
        units: {
          create: [
            { unitId: pcs.id, conversion: "1", salesCommission: "75", prices: { create: { price: "5000" } } },
            { unitId: dus.id, conversion: isi, salesCommission: "400.25" },
          ],
        },
      },
      include: { units: { orderBy: { conversion: "asc" } } },
    });
    barang.push({ id: it.id, pcs: it.units[0].id, dus: it.units[1].id, isi });
  }
  // rakitan: hanya bisa dijual
  const rk = await prisma.item.create({
    data: {
      code: "UJI8J-R",
      name: "R",
      type: "ASSEMBLY",
      units: { create: [{ unitId: pcs.id, conversion: "1", prices: { create: { price: "17000" } } }] },
      components: {
        create: [
          { componentId: barang[0].id, qty: "2" },
          { componentId: barang[1].id, qty: "0.3333" },
        ],
      },
    },
    include: { units: true },
  });
  const ref = { id: cab.id, code: cab.code, timezone: cab.timezone };
  const ctx: PurchaseCtx = { branch: ref, userId: user.id };
  const jctx: SalesCtx = { ...ctx, canPrice: true };
  const tx = <T>(fn: (t: Tx) => Promise<T>) => prisma.$transaction(fn, { timeout: 60_000, maxWait: 60_000 });
  await tx((t) => openShift(t, { branchId: cab.id, userId: user.id, openingCash: new D("0") }));
  const hariIni = localDate(new Date(), cab.timezone);

  const uang = (n: Dec) =>
    n.isZero()
      ? null
      : parseMoneyInput(
          pilih([0, 1])
            ? { method: "CASH", amount: n.toFixed(2) }
            : { method: "TRANSFER", bankId: bank.id, amount: n.toFixed(2) },
        );
  const pajak = () => {
    const taxMode = pilih(["NONE", "EXCLUDE", "INCLUDE"] as const);
    return { taxMode, taxRate: taxMode === "NONE" ? undefined : "11" };
  };
  const baris = () =>
    Array.from({ length: bulat(1, 4) }, () => {
      const b = pilih(barang);
      const besar = acak() < 0.4;
      return {
        itemUnitId: besar ? b.dus : b.pcs,
        qty: besar ? String(bulat(1, 4)) : String(bulat(1, 40)),
        price: `${bulat(0, 20) === 0 ? 0 : bulat(500, 90000)}.${pilih(["00", "33", "50"])}`,
        discount: pilih(["", "", "10", "10+5", "3.33"]),
      };
    });
  // sebagian faktur terlambat diinput: bertanggal beberapa hari lalu, jadi HPP penjualan sesudahnya dihitung ulang
  let peluangMundur = 0.6;
  const tanggal = () => (acak() < peluangMundur ? addDays(hariIni, -bulat(1, 9))! : hariIni);
  const kepala = () => ({
    supplierId: pilih(supplier),
    warehouseId: pilih(gudang),
    date: tanggal(),
    discount: pilih(["", "", "5", "2.5+1"]),
    otherCost: pilih(["0", "0", "15000.00"]),
    ...pajak(),
    note: "",
  });
  const barisJual = () =>
    [
      ...baris().map((b) => (acak() < 0.5 ? { ...b, price: null } : b)),
      ...(acak() < 0.35 ? [{ itemUnitId: rk.units[0].id, qty: String(bulat(1, 6)), price: null, discount: "" }] : []),
    ]
      // satuan dus tanpa harga memakai harga pcs x isi
      .map((b) => ({ ...b, qty: String(Math.min(Number(b.qty), 20)) }));
  const tim = () => sales.filter(() => acak() < 0.5);
  const kepalaJual = () => ({ ...kepala(), supplierId: undefined, customerId: pilih(pelanggan), sales: tim() });
  const dokumen = (
    type: "SALES_ORDER" | "SALE" | "SALES_RETURN" | "PURCHASE" | "PURCHASE_RETURN" | "POS_SALE",
    status: "DRAFT" | "POSTED" = "POSTED",
  ) =>
    prisma.document.findMany({
      where: { branchId: cab.id, type, status },
      include: { lines: true },
      orderBy: { id: "asc" },
    });

  // tiap langkah memilih dokumen yang ada saat itu; penolakan aturan bisnis wajar, galat lain tidak
  const bayarFaktur = async (id: number) => {
    const { total } = await prisma.document.findUniqueOrThrow({ where: { id } });
    await tx((t) =>
      postInvoice(t, ctx, {
        id,
        deposit: "0",
        payment: uang(total.mul(pilih([0, 0.3, 1])).toDecimalPlaces(2, D.ROUND_DOWN)),
      }),
    );
  };
  let izinLimit = 0;
  const bayarJual = async (id: number, orderId: number | null) => {
    const { total } = await prisma.document.findUniqueOrThrow({ where: { id } });
    const sisaDp = orderId === null ? new D(0) : D.max((await salesDepositOf(prisma, orderId)).balance, 0);
    const deposit = D.min(sisaDp, total)
      .mul(pilih([0, 0.5, 1]))
      .toDecimalPlaces(2);
    const bayar = total
      .sub(deposit)
      .mul(pilih([0, 0, 0.3, 1]))
      .toDecimalPlaces(2, D.ROUND_DOWN);
    const p = { id, deposit: deposit.toFixed(2), payment: uang(bayar) };
    try {
      await tx((t) => postSalesInvoice(t, jctx, { ...p, overrideCredit: false }));
    } catch (e) {
      if (!(e instanceof CreditLimitError) || acak() < 0.5) throw e;
      if ((await tx((t) => postSalesInvoice(t, jctx, { ...p, overrideCredit: true }))).overLimit) izinLimit++;
    }
  };
  const returJual = async (type: "SALE" | "POS_SALE") => {
    const f = pilih(await dokumen(type));
    if (!f) return "lewat";
    const sold = await loadSold(prisma, cab.id, f.id);
    const lines = sold.lines
      .filter((l) => l.qty.gt(l.returnedQty) && acak() < 0.7)
      .map((l) => ({ sourceLineId: l.id, qty: String(bulat(1, l.qty.sub(l.returnedQty).toNumber())) }));
    if (lines.length === 0) return "lewat";
    const q = quoteSalesReturn(sold, lines);
    return tx((t) =>
      postSalesReturn(
        t,
        jctx,
        parseSalesReturn({ clientKey: randomUUID(), invoiceId: f.id, lines, note: "" }),
        uang(q.refund),
      ),
    );
  };
  const LANGKAHNYA: Record<string, () => Promise<unknown>> = {
    returJualBebas: async () => {
      const customerId = acak() < 0.2 ? null : pilih(pelanggan);
      const raw = { ...kepalaJual(), customerId, otherCost: "0", lines: barisJual().slice(0, 2) };
      const { total } = await priceSale(prisma, parseSalesDraft(raw), {
        timezone: cab.timezone,
        at: new Date(),
        canPrice: true,
        menu: "SALE",
      });
      let left = total;
      const offsets: { documentId: number; amount: string }[] = [];
      const bills = customerId
        ? await openBills(prisma, "piutang", { branchId: cab.id, partyId: customerId, take: 3 })
        : [];
      for (const b of bills) {
        const amount = D.min(left, b.balance)
          .mul(pilih([0, 0.5, 1]))
          .toDecimalPlaces(2, D.ROUND_DOWN);
        if (amount.isZero()) continue;
        offsets.push({ documentId: b.id, amount: amount.toFixed(2) });
        left = left.sub(amount);
      }
      return tx((t) =>
        postFreeSalesReturn(t, jctx, parseFreeSalesReturn({ ...raw, clientKey: randomUUID(), offsets }), uang(left)),
      );
    },
    pesanan: async () => {
      const d = await tx((t) =>
        saveSalesOrder(t, jctx, {
          id: null,
          clientKey: randomUUID(),
          input: parseSalesDraft({ ...kepalaJual(), lines: barisJual() }),
        }),
      );
      return tx((t) => postSalesOrder(t, jctx, d.id));
    },
    dp: async () => {
      const o = pilih((await dokumen("SALES_ORDER")).filter((x) => !x.closedAt));
      if (!o) return "lewat";
      const { balance } = await salesDepositOf(prisma, o.id);
      const kind = balance.gt(0) && acak() < 0.35 ? "RETURN" : "PAY";
      const amount = (kind === "RETURN" ? balance : o.total).mul(pilih([0.2, 0.5, 1])).toDecimalPlaces(2, D.ROUND_DOWN);
      if (amount.isZero()) return "lewat";
      return tx((t) =>
        moveSalesDeposit(t, jctx, { id: o.id, kind, money: uang(amount)!, seenBalance: balance.toFixed(2) }),
      );
    },
    kirim: async () => {
      const o = pilih((await dokumen("SALES_ORDER")).filter((x) => ["WAITING", "PARTIAL"].includes(orderState(x))));
      if (!o) return "lewat";
      const lines = o.lines
        .filter((l) => l.qty.gt(l.fulfilledQty))
        .map((l) => ({
          itemUnitId: l.itemUnitId,
          qty: String(bulat(1, l.qty.sub(l.fulfilledQty).toNumber())),
          price: null,
          discount: "",
          sourceLineId: l.id,
        }));
      const d = await tx((t) =>
        saveSalesInvoice(t, jctx, {
          id: null,
          clientKey: randomUUID(),
          orderId: o.id,
          dueDate: null,
          input: parseSalesDraft({ ...kepalaJual(), customerId: o.customerId, lines }),
        }),
      );
      return bayarJual(d.id, o.id);
    },
    faktur: async () => {
      const d = await tx((t) =>
        saveSalesInvoice(t, jctx, {
          id: null,
          clientKey: randomUUID(),
          orderId: null,
          dueDate: null,
          input: parseSalesDraft({ ...kepalaJual(), lines: barisJual() }),
        }),
      );
      return bayarJual(d.id, null);
    },
    returFaktur: () => returJual("SALE"),
    returNota: () => returJual("POS_SALE"),
    beli: async () => {
      const d = await tx((t) =>
        saveInvoice(t, ctx, {
          id: null,
          clientKey: randomUUID(),
          orderId: null,
          dueDate: null,
          input: parseDraft({ ...kepala(), lines: baris() }),
        }),
      );
      return bayarFaktur(d.id);
    },
    returBeli: async () => {
      const f = pilih(await dokumen("PURCHASE"));
      if (!f) return "lewat";
      const inv = await loadReturnable(prisma, cab.id, f.id);
      const lines = inv.lines
        .filter((l) => l.qty.gt(l.returnedQty) && acak() < 0.7)
        .map((l) => ({ sourceLineId: l.id, qty: String(bulat(1, l.qty.sub(l.returnedQty).toNumber())) }));
      if (lines.length === 0) return "lewat";
      const q = quoteReturn(inv, lines);
      return tx((t) =>
        postReturn(
          t,
          ctx,
          parseReturn({ clientKey: randomUUID(), invoiceId: f.id, warehouseId: f.warehouseId, lines, note: "" }),
          uang(q.refund),
        ),
      );
    },
    kasir: () => {
      const b = pilih(barang);
      const qty = bulat(1, 30);
      const total = String(qty * 5000);
      return tx((t) =>
        postSale(
          t,
          { branch: ref, userId: user.id, canDiscount: false },
          parseSale({
            clientKey: randomUUID(),
            warehouseId: pilih(gudang),
            expectedTotal: total,
            sales: tim(),
            payments: [{ method: "CASH", amount: total }],
            lines: [{ itemUnitId: b.pcs, qty: String(qty) }],
          }),
        ),
      );
    },
    batalBeli: async () => {
      const d = pilih(await dokumen("PURCHASE"));
      return d ? tx((t) => voidInvoice(t, ctx, d.id, "uji acak")) : "lewat";
    },
    batalReturBeli: async () => {
      const d = pilih(await dokumen("PURCHASE_RETURN"));
      return d ? tx((t) => voidReturn(t, ctx, d.id, "uji acak")) : "lewat";
    },
    batalNota: async () => {
      const d = pilih(await dokumen("POS_SALE"));
      return d ? tx((t) => voidSale(t, { branch: ref, userId: user.id }, { id: d.id, reason: "uji acak" })) : "lewat";
    },
    batalFaktur: async () => {
      const d = pilih(await dokumen("SALE"));
      return d ? tx((t) => voidSalesInvoice(t, jctx, d.id, "uji acak")) : "lewat";
    },
    batalRetur: async () => {
      const d = pilih(await dokumen("SALES_RETURN"));
      return d ? tx((t) => voidSalesReturn(t, jctx, d.id, "uji acak")) : "lewat";
    },
    batalPesanan: async () => {
      const d = pilih(await dokumen("SALES_ORDER"));
      return d ? tx((t) => voidSalesOrder(t, jctx, d.id, "uji acak")) : "lewat";
    },
    tutup: async () => {
      const d = pilih(await dokumen("SALES_ORDER"));
      return d ? tx((t) => closeSalesOrder(t, jctx, d.id, !d.closedAt)) : "lewat";
    },
  };
  const kali = (n: number, ...x: string[]) => Array.from({ length: n }, () => x).flat();
  const bobot = [
    ...kali(7, "beli"),
    ...kali(4, "kirim", "returFaktur"),
    ...kali(3, "pesanan", "dp", "faktur", "kasir", "batalRetur"),
    ...kali(2, "returJualBebas", "returNota", "batalFaktur", "batalNota"),
    "returBeli",
    "batalBeli",
    "batalReturBeli",
    "batalPesanan",
    "tutup",
  ];
  const hitung: Record<string, { ok: number; tolak: number }> = {};
  const alasan = new Map<string, number>();
  const jalan = async (nama: string) => {
    const h = (hitung[nama] ??= { ok: 0, tolak: 0 });
    try {
      if ((await LANGKAHNYA[nama]()) !== "lewat") h.ok++;
    } catch (e) {
      const bisnis =
        e instanceof PurchaseError || e instanceof StockError || e instanceof JournalError || e instanceof PosError;
      if (!bisnis) {
        gagal++;
        console.error(`GAGAL ${nama}: galat tak terduga`, e);
        return;
      }
      h.tolak++;
      const pesan = `${nama}: ${e.message.replace(/UJI8J-\w+|\d[\d./]*(\/\w+)*/g, "#")}`;
      alasan.set(pesan, (alasan.get(pesan) ?? 0) + 1);
    }
  };

  const saldo = async (k: string) => {
    const r = await prisma.journalLine.aggregate({
      _sum: { debit: true, credit: true },
      where: { accountId: akun[k] },
    });
    return new D(r._sum.debit ?? 0).sub(r._sum.credit ?? 0);
  };
  const ids = barang.map((b) => b.id);
  const periksa = async (kapan: string, rinci: boolean) => {
    const beda: string[] = [];
    const sama = (nama: string, a: Dec, b: Dec) => {
      if (!a.eq(b)) beda.push(`${nama}: ${a.toFixed(2)} dan ${b.toFixed(2)}`);
      else if (rinci) console.log(`OK    ${nama}: ${a.toFixed(2)}`);
    };
    const jumlah = (x: Dec[]) => x.reduce((a, b) => a.add(b), new D(0));
    // nilai persediaan dihitung mandiri: isi lapisan FIFO dikurangi kekurangan yang belum tertutup (biaya sementara)
    const lapisan = jumlah(
      (await prisma.stockLayer.findMany({ where: { itemId: { in: ids } } })).map((l) => l.qtyRemaining.mul(l.unitCost)),
    );
    // pengembalian kekurangan tersimpan sebagai jumlah minus, jadi cukup dijumlahkan
    const kurang = jumlah(
      (await prisma.stockLayerUsage.findMany({ where: { layerId: null, movement: { itemId: { in: ids } } } })).map(
        (u) => u.qty.sub(u.coveredQty).mul(u.unitCost),
      ),
    );
    const gerakan = await prisma.stockMovement.count({ where: { itemId: { in: ids } } });
    const [nilai, buku] = [lapisan.sub(kurang), await saldo("ITEM_PERS")];
    // tiap gerakan dibulatkan ke sen, jadi selisihnya paling banyak setengah sen per pembulatan
    if (nilai.sub(buku).abs().gt(new D("0.01").mul(gerakan)))
      beda.push(`nilai persediaan: lapisan ${nilai.toFixed(2)}, akun ${buku.toFixed(2)}`);
    else if (rinci)
      console.log(`OK    nilai persediaan: lapisan ${nilai.toFixed(2)}, akun ${buku.toFixed(2)} (${gerakan} gerakan)`);
    const semua = await prisma.document.findMany({
      where: { branchId: cab.id, status: "POSTED" },
      include: {
        lines: { include: { components: true, item: true, itemUnit: true } },
        sales: { include: { salesperson: true } },
      },
    });
    const dari = (...t: string[]) => semua.filter((d) => t.includes(d.type));
    const [terjual, kembali] = [dari("SALE", "POS_SALE"), dari("SALES_RETURN")];
    const piutang: Dec[] = [];
    for (const f of dari("SALE")) piutang.push((await receivableOf(prisma, f.id)).balance);
    sama("sisa piutang semua faktur = akun piutang", jumlah(piutang), await saldo("JUAL_KREDIT"));
    const perOrang: Dec[] = [];
    for (const p of pelanggan) perOrang.push(await customerReceivable(prisma, p));
    sama("piutang menurut pelanggan = akun piutang", jumlah(perOrang), await saldo("JUAL_KREDIT"));
    if (piutang.some((h) => h.isNegative())) beda.push("ada piutang faktur minus");
    // pendapatan dan pajak dihitung dari dokumen yang masih berlaku
    const akunJumlah = async (...k: string[]) => {
      let x = new D(0);
      for (const n of k) x = x.add(await saldo(n));
      return x.neg();
    };
    sama(
      "penjualan bersih = akun pendapatan dan potongan",
      jumlah(terjual.map((d) => d.total.sub(d.tax).sub(d.otherCost))).sub(jumlah(kembali.map((d) => d.subtotal))),
      await akunJumlah("ITEM_JUAL", "ITEM_JASA", "JUAL_POT", "KSR_POT", "RJ_POT"),
    );
    sama(
      "pajak penjualan = akun pajak",
      jumlah(terjual.map((d) => d.tax)).sub(jumlah(kembali.map((d) => d.tax))),
      await akunJumlah("JUAL_PAJAK", "KSR_PAJAK", "RJ_PAJAK"),
    );
    sama("biaya lain = akun biaya", jumlah(dari("SALE").map((d) => d.otherCost)), await akunJumlah("JUAL_BIAYA"));
    for (const d of terjual) {
      const balik = kembali.filter((k) => k.sourceId === d.id);
      for (const l of d.lines) {
        const q = jumlah(
          balik
            .flatMap((k) => k.lines)
            .filter((x) => x.sourceLineId === l.id)
            .map((x) => x.qty),
        );
        if (q.gt(l.qty)) beda.push(`${d.number} baris ${l.lineNo}: diretur ${q} dari ${l.qty}`);
      }
      const habis = d.lines.every((l) =>
        jumlah(
          balik
            .flatMap((k) => k.lines)
            .filter((x) => x.sourceLineId === l.id)
            .map((x) => x.qty),
        ).eq(l.qty),
      );
      for (const x of d.sales) {
        const bersih = x.commission.add(
          jumlah(
            balik
              .flatMap((k) => k.sales)
              .filter((y) => y.position === x.position)
              .map((y) => y.commission),
          ),
        );
        // komisi bersih = rumus sistemnya atas barang yang tidak diretur (selisih sen pembulatan)
        const tinggal = d.lines.map((l) => {
          const balikBaris = balik.flatMap((k) => k.lines).filter((y) => y.sourceLineId === l.id);
          return { ...l, sisa: l.qty.sub(jumlah(balikBaris.map((y) => y.qty))) };
        });
        const perBarang = (nilai: (l: (typeof tinggal)[number]) => Prisma.Decimal) =>
          jumlah(tinggal.filter((l) => l.total.gt(0)).map((l) => l.sisa.mul(nilai(l))));
        const wajar =
          x.commissionSystem === "INVOICE_TOTAL"
            ? d.total.sub(jumlah(balik.map((k) => k.total))).div(100)
            : x.commissionSystem === "ITEM"
              ? perBarang((l) => l.itemUnit.salesCommission)
              : x.commissionByAmount
                ? perBarang(() => new D(750))
                : perBarang((l) => l.total.div(l.qty).mul(2).div(100));
        const tetap = x.commissionSystem === "INVOICE_TOTAL" ? d.otherCost.div(100) : new D(0); // biaya lain tidak kembali
        if (bersih.sub(wajar).abs().gt("0.05") || (habis && bersih.sub(tetap).abs().gt("0.01")))
          beda.push(`${d.number} komisi bersih ${bersih}`);
      }
    }
    const pesanan = await prisma.document.findMany({
      where: { branchId: cab.id, type: "SALES_ORDER" },
      include: { lines: true },
    });
    const dp: Dec[] = [];
    for (const o of pesanan) {
      const x = (await salesDepositOf(prisma, o.id)).balance;
      dp.push(x);
      if (x.isNegative()) beda.push(`DP ${o.number} minus`);
      if ((o.status === "VOID" || o.closedAt) && x.gt(0)) beda.push(`DP ${o.number} tertinggal`);
      for (const l of o.lines) {
        const dikirim = jumlah(
          dari("SALE")
            .flatMap((f) => f.lines)
            .filter((fl) => fl.sourceLineId === l.id)
            .map((fl) => fl.qty),
        );
        if (!dikirim.eq(l.fulfilledQty) || dikirim.gt(l.qty))
          beda.push(`${o.number} baris ${l.lineNo}: dikirim ${dikirim}, tercatat ${l.fulfilledQty}, dipesan ${l.qty}`);
      }
    }
    sama("sisa DP semua pesanan = akun uang muka", jumlah(dp), (await saldo("SO_DP")).neg());
    const bayar = await prisma.payment.findMany({ where: { branchId: cab.id } });
    const arus = jumlah(bayar.map((p) => (p.direction === "IN" ? p.amount : p.amount.neg())));
    let kas = new D(0);
    for (const k of ["SO_KAS", "JUAL_TUNAI", "RJ_TUNAI", "BELI_TUNAI", "RB_TUNAI", "BANK", "KSR_TUNAI"])
      kas = kas.add(await saldo(k));
    let komisi = new D(0); // komisi keluar dari kas tanpa Payment
    for (const k of ["JUAL_KOMISI", "RJ_KOMISI", "KSR_KOMISI"]) komisi = komisi.add(await saldo(k));
    sama("semua pembayaran = akun kas dan bank sebelum komisi", arus, kas.add(komisi));
    // isi gudang dihitung ulang dari dokumen yang masih berlaku
    const arah: Record<string, number> = { PURCHASE: 1, SALES_RETURN: 1, PURCHASE_RETURN: -1, SALE: -1, POS_SALE: -1 };
    const gerak = semua.flatMap((d) =>
      d.lines.flatMap((l) =>
        (l.item.type === "GOODS" ? [l.qty.mul(l.conversion)] : l.components.map((c) => c.qty)).map((q) =>
          q.mul(arah[d.type] ?? 0),
        ),
      ),
    );
    const stok = await prisma.stockBalance.aggregate({ _sum: { qty: true }, where: { itemId: { in: ids } } });
    sama("isi gudang = beli - retur beli - jual + retur jual", jumlah(gerak), stok._sum.qty ?? new D(0));
    const rusak = (await verifyBalances(prisma, ids)).length + (await verifyLayers(prisma, ids)).length;
    if (rusak) beda.push(`${rusak} saldo atau lapisan stok tidak cocok`);
    beda.push(...(await netTidakCocok(cab.id)));
    const { ini, awalLalu } = duaBulan(cab.timezone);
    const rentang = await konteks([cab.id], awalLalu, ini);
    beda.push(...(await laporanJualTidakCocok(rentang)), ...(await laporanBeliTidakCocok(rentang)));
    beda.push(...(await tagihanTidakCocok(rentang)));
    beda.push(...(await bukuTidakCocok(rentang)), ...(await labaNeracaTidakCocok(rentang)));
    const jurnal = await prisma.journal.findMany({ where: { branchId: cab.id }, include: { lines: true } });
    const timpang = jurnal.filter((j) => !jumlah(j.lines.map((l) => l.debit.sub(l.credit))).isZero()).length;
    if (timpang) beda.push(`${timpang} jurnal tidak seimbang`);
    if (rinci)
      console.log(
        `OK    ${jurnal.length} jurnal, ${terjual.length} penjualan, ${kembali.length} retur, ${pesanan.length} pesanan berlaku; ${izinLimit} faktur melewati limit dengan izin`,
      );
    beda.forEach((b) => console.log("   ", b));
    cek(`${kapan}: ketidakcocokan`, beda.length, 0);
  };
  console.log(`benih ${BENIH}, ${LANGKAH} langkah`);
  // pembukaan tanpa retur dan pembatalan, karena keduanya membuat tanggal mundur ditolak
  for (let i = 0; i < 40; i++) await jalan(pilih(["beli", "beli", "faktur", "faktur", "kasir"]));
  await periksa("setelah pembukaan bertanggal mundur", false);
  const selisih = await prisma.journal.count({
    where: { branchId: cab.id, refType: { in: ["PURCHASE_SELISIH", "SALE_SELISIH"] }, note: { contains: "mundur" } },
  });
  cek("hitung ulang tanggal mundur terjadi", selisih > 3, true);
  peluangMundur = 0.15;
  for (let i = 0; i < LANGKAH;) {
    const n = i < LANGKAH / 2 ? 1 : bulat(1, 4); // paruh kedua: sampai 4 langkah bersamaan
    await Promise.all(Array.from({ length: n }, () => jalan(pilih(bobot))));
    const lama = i;
    i += n;
    if (Math.floor(i / 60) > Math.floor(lama / 60)) await periksa(`setelah ${i} langkah`, false);
  }
  // langkah yang kebetulan selalu ditolak dicoba lagi dengan stok dan dokumen baru, supaya semuanya benar-benar teruji
  for (const k of new Set(bobot))
    for (let n = 0; n < 40 && !hitung[k]?.ok; n++)
      for (const x of ["beli", "beli", "pesanan", "faktur", "kasir", "returFaktur", k]) await jalan(x);
  await periksa("akhir", true);
  console.log(
    Object.entries(hitung)
      .map(([k, v]) => `${k} ${v.ok} jadi/${v.tolak} ditolak`)
      .join(", "),
  );
  for (const [k, v] of [...alasan].sort((a, b) => b[1] - a[1])) console.log(`   ${v}x ${k}`);
  for (const k of new Set(bobot)) if (!hitung[k]?.ok) cek(`langkah ${k} pernah berhasil`, 0, "lebih dari 0");
}

main()
  .catch((e) => {
    gagal++;
    console.error(e);
  })
  .finally(async () => {
    await bersihkan().catch((e) => {
      gagal++;
      console.error(e);
    });
    console.log(gagal ? `\n${gagal} GAGAL` : "\nSEMUA LULUS");
    process.exitCode = gagal ? 1 : 0;
    await prisma.$disconnect();
  });
