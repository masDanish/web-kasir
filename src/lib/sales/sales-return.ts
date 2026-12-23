// Retur jual. Dari faktur atau nota kasir: barang kembali dengan harga dan HPP transaksi asal dan memotong piutang faktur itu dulu.
// Tanpa faktur (seperti iPOS): pelanggan dan barang dipilih sendiri, harganya harga jual sekarang atau diketik pemegang hak, dan
// HPP-nya harga pokok master. Keduanya bisa memotong piutang faktur lain milik pelanggan yang sama; sisanya uang kembali.
// Aturan sementara (belum terverifikasi di iPOS): barang kembali ke gudang asal; biaya lain tidak ikut dikembalikan; uang kembali tidak
// lewat laci shift; komisi sales dan poin hanya dikurangi retur yang diketahui penjualan asalnya.
import { Prisma, type CommissionSystem } from "../../generated/prisma/client";
import {
  assertPeriodOpen,
  assertVoidable,
  mappedAccounts,
  postJournal,
  reverseJournal,
  type JournalLineInput,
} from "../accounting/journal";
import { advisoryLock } from "../core/lock";
import { nextNumber } from "../core/numbering";
import { allocate, computeTotals, splitTotals, toBaseQty } from "../catalog/pricing";
import {
  checkDocAccounts,
  lockDocument,
  moneyAccount,
  NO_ACCOUNTS,
  readAccounts,
  readKey,
  type DocAccounts,
  type MoneyInput,
  guardAccounts,
} from "../purchase/purchase";
import { parseReturnLines, readOffsets, type Offset } from "../purchase/purchase-return";
import {
  expiryOf,
  loadSalePoints,
  pointBase,
  postPoints,
  readPointRule,
  returnPoints,
  voidPoints,
  type SalePoints,
} from "../points/points";
import { receivableFrom, receivableOf, receivableSelect } from "./receivable";
import { goodsAccounts, revenueAccounts, stockNeeds, type Leaf } from "./sale-goods";
import { hasCommissionJournal, postCommission, voidCommission } from "./commission-journal";
import { returnedCommission } from "./commission";
import { parseSalesDraft, SalesError, type SalesCtx, type SalesDraftInput } from "./sales";
import { priceSale } from "./sales-pricing";
import { lockStock, postStockIn } from "../stock/stock";
import { postStockReturn, voidStock, voidStockReturn } from "../stock/stock-return";

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;
type Tx = Prisma.TransactionClient;
type Ctx = Pick<SalesCtx, "branch" | "userId">;
const REF = "SALES_RETURN";
const zero = new D(0);
const round2 = (v: Dec) => v.toDecimalPlaces(2, D.ROUND_HALF_UP);
const round4 = (v: Dec) => v.toDecimalPlaces(4, D.ROUND_HALF_UP);
const sum = (v: Dec[]) => v.reduce((s, x) => s.add(x), zero);
const SOURCE_TYPES: ("SALE" | "POS_SALE")[] = ["SALE", "POS_SALE"];

export type SalesReturnInput = {
  clientKey: string;
  invoiceId: number;
  lines: { sourceLineId: number; qty: string; serials?: string[] }[];
  offsets?: Offset[]; // piutang lain milik pelanggan yang sama yang ikut dipotong
  note: string | null;
};

export function parseSalesReturn(raw: unknown): SalesReturnInput {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  return {
    clientKey: readKey(r.clientKey),
    ...parseReturnLines(raw),
    offsets: readOffsets(r.offsets),
    note: typeof r.note === "string" ? r.note.trim().slice(0, 200) || null : null,
  };
}

type Part = { itemId: number; qty: Dec; returned: Dec }; // isi satu baris rakitan: jumlah terjual dan yang sudah kembali
export type SoldLine = {
  id: number;
  itemId: number;
  itemUnitId: number;
  code: string;
  name: string;
  unitName: string;
  type: "GOODS" | "SERVICE" | "ASSEMBLY" | "NON_INVENTORY";
  qty: Dec;
  conversion: Dec;
  parts: Part[];
  returnedQty: Dec;
  returnedGoods: Dec; // dari retur yang masih berlaku
  goods: Dec; // nilai bersih: setelah semua diskon, tanpa pajak dan biaya lain
  net: Dec; // nilai baris setelah diskon baris, sebelum diskon nota
  tax: Dec;
  salesCommission: Dec; // komisi per satuan saat dijual
  revenue: Dec; // nilai yang dulu dicatat sebagai pendapatan; revenue - goods = bagian diskon nota
  noPoints: boolean;
  useSerial: boolean;
  serials: string[]; // nomor seri yang terjual di baris ini dan belum kembali
};
export type SoldDoc = {
  id: number;
  type: "SALE" | "POS_SALE";
  number: string;
  customerId: number | null;
  warehouseId: number;
  taxRate: Dec;
  taxAccountId: number | null; // akun pilihan faktur asal; retur membalik ke akun yang sama
  discountAccountId: number | null;
  debt: Dec;
  returnedTax: Dec;
  returnedGoods: Dec;
  // returned = komisi yang sudah dikurangi retur
  sales: {
    salespersonId: number;
    position: number;
    commission: Dec;
    commissionSystem: CommissionSystem | null; // null = nota lama
    commissionByAmount: boolean;
    commissionRate: Dec;
    commissionAmount: Dec;
    returned: Dec;
  }[];
  lines: SoldLine[];
  points: SalePoints;
};

/** Isi faktur atau nota kasir dan sisa yang masih bisa diretur. */
export async function loadSold(db: Tx, branchId: number, id: number): Promise<SoldDoc> {
  const doc = await db.document.findFirst({
    where: { id, branchId, type: { in: SOURCE_TYPES } },
    include: {
      sales: { orderBy: { position: "asc" } },
      lines: {
        orderBy: { lineNo: "asc" },
        include: { item: true, itemUnit: { include: { unit: true } }, components: true },
      },
    },
  });
  if (!doc) throw new SalesError("Faktur atau nota tidak ditemukan.");
  if (doc.status !== "POSTED")
    throw new SalesError("Hanya penjualan yang sudah diposting dan tidak dibatalkan yang bisa diretur.");
  const prior = await db.document.findMany({
    where: { sourceId: id, type: REF, status: "POSTED" },
    include: { sales: true, lines: { include: { components: true } } },
  });
  const priorLines = prior.flatMap((p) => p.lines);
  // uraian nilai yang sama persis dengan saat posting, dari angka yang tersimpan
  const nets = doc.lines.map((l) => l.total);
  const totals = computeTotals({
    nets,
    discount: doc.discount,
    otherCost: doc.otherCost,
    taxMode: doc.taxMode,
    taxRate: doc.taxRate,
  });
  const values = splitTotals(nets, totals, doc.taxMode);
  const inside = allocate(doc.taxMode === "INCLUDE" ? totals.tax : zero, nets);
  const debt = receivableFrom(await db.document.findUniqueOrThrow({ where: { id }, select: receivableSelect })).balance;
  return {
    id,
    type: doc.type as SoldDoc["type"],
    number: doc.number,
    customerId: doc.customerId,
    warehouseId: doc.warehouseId!,
    taxRate: doc.taxRate,
    taxAccountId: doc.taxAccountId,
    discountAccountId: doc.discountAccountId,
    points: await loadSalePoints(db, id),
    debt,
    returnedTax: sum(prior.map((p) => p.tax)),
    returnedGoods: sum(prior.map((p) => p.subtotal)),
    sales: doc.sales.map((s) => ({
      salespersonId: s.salespersonId,
      position: s.position,
      commission: s.commission,
      commissionSystem: s.commissionSystem,
      commissionByAmount: s.commissionByAmount,
      commissionRate: s.commissionRate,
      commissionAmount: s.commissionAmount,
      returned: sum(
        prior.flatMap((p) => p.sales.filter((x) => x.position === s.position).map((x) => x.commission.neg())),
      ),
    })),
    lines: doc.lines.map((l, i) => {
      const mine = priorLines.filter((p) => p.sourceLineId === l.id);
      return {
        id: l.id,
        itemId: l.itemId,
        itemUnitId: l.itemUnitId,
        code: l.item.code,
        name: l.item.name,
        unitName: l.itemUnit.unit.name,
        type: l.item.type,
        qty: l.qty,
        conversion: l.conversion,
        parts: l.components.map((c) => ({
          itemId: c.componentId,
          qty: c.qty,
          returned: sum(
            mine.flatMap((p) => p.components.filter((x) => x.componentId === c.componentId).map((x) => x.qty)),
          ),
        })),
        returnedQty: sum(mine.map((p) => p.qty)),
        returnedGoods: sum(mine.map((p) => p.total)),
        goods: values[i].goods,
        net: nets[i],
        salesCommission: l.salesCommission,
        tax: values[i].tax,
        revenue: nets[i].sub(inside[i]),
        noPoints: l.item.noPoints,
        useSerial: l.item.useSerial,
        serials: l.serialNos.filter((n) => !mine.some((p) => p.serialNos.includes(n))),
      };
    }),
  };
}

export type SalesReturnLine = {
  source: SoldLine;
  qty: Dec;
  baseQty: Dec;
  goods: Dec;
  revenue: Dec;
  parts: { itemId: number; qty: Dec }[];
  serials: string[];
};
export type SalesReturnQuote = {
  lines: SalesReturnLine[];
  subtotal: Dec;
  tax: Dec;
  total: Dec;
  offset: Dec;
  refund: Dec; // uang yang dikembalikan
  pointValue: Dec; // bagian yang dulu dibayar poin, kembali sebagai poin
  pointsBack: number;
  pointsRevoked: number; // poin dari penjualan ini yang dicabut
  commissions: Dec[];
};

/**
 * Hitung nilai retur. Semua nilai dihitung kumulatif lalu dikurangi retur sebelumnya,
 * sehingga meretur habis sedikit demi sedikit selalu berjumlah tepat sama dengan nilai penjualannya.
 */
export function quoteSalesReturn(sold: SoldDoc, wanted: SalesReturnInput["lines"]): SalesReturnQuote {
  const lines = wanted.map((w): SalesReturnLine => {
    const source = sold.lines.find((l) => l.id === w.sourceLineId);
    if (!source) throw new SalesError(`Barang tidak ada di ${sold.number}.`);
    const qty = new D(w.qty);
    const left = source.qty.sub(source.returnedQty);
    if (qty.gt(left))
      throw new SalesError(`Item ${source.code}: jumlah retur melebihi sisa yang bisa diretur (${left.toString()}).`);
    const baseQty = toBaseQty(qty, source.conversion);
    if (!baseQty.eq(round4(baseQty)))
      throw new SalesError(`Item ${source.code}: jumlah dalam satuan dasar lebih dari 4 angka desimal.`);
    // kelengkapan serial diperiksa mesin stok; di sini hanya asalnya
    const serials = w.serials ?? [];
    const foreign = serials.find((n) => !source.serials.includes(n));
    if (foreign)
      throw new SalesError(
        `Item ${source.code}: nomor seri ${foreign} bukan dari baris penjualan ini atau sudah diretur.`,
      );
    const until = source.returnedQty.add(qty);
    const share = (v: Dec, n: Dec) => v.mul(n).div(source.qty);
    return {
      source,
      qty,
      baseQty,
      serials,
      goods: D.max(round2(share(source.goods, until)).sub(source.returnedGoods), zero),
      revenue: round2(share(source.revenue, until)).sub(round2(share(source.revenue, source.returnedQty))),
      parts: source.parts.map((p) => ({
        itemId: p.itemId,
        qty: D.max(round4(share(p.qty, until)).sub(p.returned), zero),
      })),
    };
  });
  // jumlah tiap baris yang sudah kembali, termasuk retur ini
  const until = sold.lines.map((l) => ({
    ...l,
    returnedQty: l.returnedQty.add(lines.find((x) => x.source.id === l.id)?.qty ?? zero),
  }));
  const taxUntil = sum(until.map((l) => l.tax.mul(l.returnedQty).div(l.qty)));
  const tax = D.max(round2(taxUntil).sub(sold.returnedTax), zero);
  const subtotal = sum(lines.map((l) => l.goods));
  const total = subtotal.add(tax);
  const offset = D.min(total, D.max(sold.debt, zero));
  const returned = {
    goods: sold.returnedGoods.add(subtotal),
    total: sold.returnedGoods.add(sold.returnedTax).add(total),
  };
  const commissions = sold.sales.map((s) =>
    returnedCommission({ ...s, people: sold.sales.length }, until, returned).sub(s.returned),
  );
  const pointGoods = pointBase(
    lines.map((l) => l.source),
    lines.map((l) => l.goods),
  );
  const points = returnPoints(sold.points, total, pointGoods);
  const pointValue = D.min(points.value, total.sub(offset));
  return {
    lines,
    subtotal,
    tax,
    total,
    offset,
    refund: total.sub(offset).sub(pointValue),
    pointValue,
    pointsBack: points.giveBack,
    pointsRevoked: points.revoke,
    commissions,
  };
}

/** Kunci penjualan asal dengan kunci yang sama seperti saat dibatalkan, supaya retur dan pembatalan bergantian. */
async function lockSource(tx: Tx, ctx: Ctx, id: number) {
  const head = await tx.document.findFirst({
    where: { id, branchId: ctx.branch.id, type: { in: SOURCE_TYPES } },
    select: { type: true, clientKey: true },
  });
  if (!head) throw new SalesError("Faktur atau nota tidak ditemukan.");
  if (head.type === "POS_SALE") await advisoryLock(tx, `pos:${head.clientKey}`);
  else await lockDocument(tx, id);
}

type Posted = { id: number; number: string; total: Dec; offset: Dec; refund: Dec };
type Ready = {
  clientKey: string;
  source: SoldDoc | null;
  customerId: number | null;
  warehouseId: number;
  note: string | null;
  subtotal: Dec;
  tax: Dec;
  taxRate: Dec;
  total: Dec;
  otherCost: Dec; // hanya retur tanpa faktur; masuk total kecuali accounts.otherCostSeparate
  accounts: DocAccounts; // akun pajak dan biaya lain pilihan; kosong = Setting Perkiraan
  discountAccountId: number | null; // akun potongan nota faktur asal
  offsets: { documentId: number; amount: Dec }[];
  points: { value: Dec; back: number; revoked: number };
  commissions: Dec[]; // searah source.sales
  lines: {
    itemId: number;
    itemUnitId: number;
    type: SoldLine["type"];
    qty: Dec;
    conversion: Dec;
    goods: Dec; // nilai bersih tanpa pajak
    revenue: Dec; // pendapatan yang dibalik
    sourceLineId: number | null;
    serials: string[];
  }[];
  leaves: Leaf[]; // barang yang kembali, rakitan sudah diurai
};

/** Retur yang sudah tersimpan dengan kunci klien yang sama, atau null. */
async function findTwin(tx: Tx, ctx: Ctx, clientKey: string, sourceId: number | null): Promise<Posted | null> {
  const twin = await tx.document.findUnique({
    where: { clientKey },
    include: { offsetsAsReturn: true, allocations: { include: { payment: true } } },
  });
  if (!twin) return null;
  if (twin.type !== REF || twin.branchId !== ctx.branch.id || twin.userId !== ctx.userId || twin.sourceId !== sourceId)
    throw new SalesError("Kunci dokumen sudah dipakai, muat ulang halaman.");
  if (twin.status === "VOID") throw new SalesError("Retur ini sudah dibatalkan. Muat ulang halaman untuk retur baru.");
  const offset = sum(twin.offsetsAsReturn.map((o) => o.amount));
  const cash = sum(twin.allocations.filter((a) => a.payment.method !== "POINT").map((a) => a.amount));
  return { id: twin.id, number: twin.number, total: twin.total, offset, refund: cash };
}

/** Kunci penjualan asal dan faktur yang dipotong. Nota kasir punya kunci sendiri; faktur dikunci menurut id naik. */
async function lockAll(tx: Tx, ctx: Ctx, sourceId: number | null, targets: number[]) {
  const ids = new Set(targets);
  if (sourceId !== null) {
    const head = await tx.document.findFirst({
      where: { id: sourceId, branchId: ctx.branch.id, type: { in: SOURCE_TYPES } },
      select: { type: true },
    });
    if (head?.type === "SALE") ids.add(sourceId);
    else await lockSource(tx, ctx, sourceId);
  }
  for (const id of [...ids].sort((a, b) => a - b)) await lockDocument(tx, id);
}

/** Periksa faktur lain yang dipotong. Semua fakturnya harus sudah dikunci pemanggil. */
async function checkOffsets(tx: Tx, ctx: Ctx, customerId: number | null, offsets: Offset[]): Promise<Ready["offsets"]> {
  const out: Ready["offsets"] = [];
  for (const o of offsets) {
    const doc = await tx.document.findFirst({
      where: {
        id: o.documentId,
        branchId: ctx.branch.id,
        customerId: customerId ?? 0,
        type: { in: ["SALE", "OPENING_RECEIVABLE"] },
        status: "POSTED",
      },
      select: { number: true },
    });
    if (!doc) throw new SalesError("Ada faktur yang bukan milik pelanggan atau cabang ini, atau sudah dibatalkan.");
    const { balance } = await receivableOf(tx, o.documentId);
    const amount = new D(o.amount);
    if (amount.gt(balance))
      throw new SalesError(`Faktur ${doc.number}: potongan melebihi sisa piutang (${balance.toFixed(2)}).`);
    out.push({ documentId: o.documentId, amount });
  }
  return out;
}

/**
 * Posting retur dari faktur atau nota. refund = uang yang dikembalikan ke pelanggan; wajib tepat sama dengan kelebihan di atas
 * piutang yang dipotong, jadi bila piutang berubah sejak layar dibuka, retur ditolak dan pengguna memeriksa ulang.
 * Urutan kunci: kunci klien, penjualan asal dan faktur yang dipotong, stok, lalu nomor.
 */
export async function postSalesReturn(
  tx: Tx,
  ctx: Ctx,
  input: SalesReturnInput,
  refund: MoneyInput | null,
): Promise<Posted> {
  await advisoryLock(tx, `jual:${input.clientKey}`);
  const twin = await findTwin(tx, ctx, input.clientKey, input.invoiceId);
  if (twin) return twin;
  const others = input.offsets ?? [];
  if (others.some((o) => o.documentId === input.invoiceId))
    throw new SalesError("Piutang faktur asal sudah dipotong otomatis.");
  await lockAll(
    tx,
    ctx,
    input.invoiceId,
    others.map((o) => o.documentId),
  );
  const sold = await loadSold(tx, ctx.branch.id, input.invoiceId);
  const q = quoteSalesReturn(sold, input.lines);
  const offsets = await checkOffsets(tx, ctx, sold.customerId, others);
  if (q.offset.gt(0)) offsets.unshift({ documentId: sold.id, amount: q.offset });

  // barang yang kembali ke stok: barang biasa, atau komponen rakitan yang punya stok
  const goodsItems = new Set(
    (
      await tx.item.findMany({
        where: { id: { in: q.lines.flatMap((l) => l.parts.map((p) => p.itemId)) }, type: "GOODS" },
        select: { id: true },
      })
    ).map((i) => i.id),
  );
  const leaves = q.lines.flatMap((l, line): Leaf[] =>
    l.source.type === "ASSEMBLY"
      ? l.parts.map((p) => ({ line, itemId: p.itemId, qty: p.qty, stocked: goodsItems.has(p.itemId) }))
      : [
          {
            line,
            itemId: l.source.itemId,
            qty: l.baseQty,
            stocked: l.source.type === "GOODS",
            serials: l.serials,
          },
        ],
  );
  return writeReturn(
    tx,
    ctx,
    {
      clientKey: input.clientKey,
      source: sold,
      customerId: sold.customerId,
      warehouseId: sold.warehouseId,
      note: input.note,
      subtotal: q.subtotal,
      tax: q.tax,
      taxRate: sold.taxRate,
      total: q.total,
      otherCost: zero,
      accounts: { ...NO_ACCOUNTS, taxAccountId: sold.taxAccountId },
      discountAccountId: sold.discountAccountId,
      offsets,
      points: { value: q.pointValue, back: q.pointsBack, revoked: q.pointsRevoked },
      commissions: q.commissions,
      lines: q.lines.map((l) => ({
        itemId: l.source.itemId,
        itemUnitId: l.source.itemUnitId,
        type: l.source.type,
        qty: l.qty,
        conversion: l.source.conversion,
        goods: l.goods,
        revenue: l.revenue,
        sourceLineId: l.source.id,
        serials: l.serials,
      })),
      leaves,
    },
    refund,
  );
}

export type FreeSalesReturnInput = {
  clientKey: string;
  draft: SalesDraftInput;
  offsets: Offset[];
  accounts: DocAccounts; // seperti retur beli tanpa faktur: akun pajak, biaya lain, dan kas pembayar biaya
};
export function parseFreeSalesReturn(raw: unknown): FreeSalesReturnInput {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const draft = parseSalesDraft({ ...r, accounts: undefined });
  const read = readAccounts(r.accounts);
  // tanpa biaya lain, pilihan "dibayar terpisah" tidak berarti apa-apa
  const accounts = new D(draft.otherCost).isZero()
    ? { ...read, otherCostSeparate: false, otherCostFromId: null }
    : read;
  return {
    clientKey: readKey(r.clientKey),
    // retur tanpa faktur tidak memakai sales (keputusan pemilik 2026-12-22)
    draft: { ...draft, sales: [], lines: draft.lines.map((l) => ({ ...l, sourceLineId: null })) },
    offsets: readOffsets(r.offsets),
    accounts,
  };
}

/**
 * Posting retur tanpa faktur. Harga dan diskonnya dihitung seperti penjualan hari ini; mengetiknya butuh hak hargajual.update.
 * Barang masuk sebagai lapisan baru berbiaya harga pokok master. Barang bernomor seri harus diretur dari fakturnya,
 * supaya riwayat nomornya tetap tersambung.
 */
export async function postFreeSalesReturn(
  tx: Tx,
  ctx: SalesCtx,
  input: FreeSalesReturnInput,
  refund: MoneyInput | null,
): Promise<Posted> {
  const { branch } = ctx;
  await advisoryLock(tx, `jual:${input.clientKey}`);
  const twin = await findTwin(tx, ctx, input.clientKey, null);
  if (twin) return twin;
  await lockAll(
    tx,
    ctx,
    null,
    input.offsets.map((o) => o.documentId),
  );
  const { draft } = input;
  const warehouse = await tx.warehouse.findFirst({
    where: { id: draft.warehouseId, branchId: branch.id, active: true, isTransit: false },
    select: { id: true },
  });
  if (!warehouse) throw new SalesError("Gudang tidak ditemukan atau bukan milik cabang ini.");
  const { accounts } = input;
  if (accounts.otherCostSeparate && accounts.otherCostFromId === null)
    throw new SalesError("Pilih akun kas yang membayar biaya lain.");
  guardAccounts(accounts);
  await checkDocAccounts(tx, branch.id, accounts);
  // biaya yang dibayar terpisah tidak masuk total retur, jadi dihitung tanpa biaya lain
  const otherCost = new D(draft.otherCost);
  const priced = await priceSale(tx, accounts.otherCostSeparate ? { ...draft, otherCost: "0" } : draft, {
    timezone: branch.timezone,
    at: new Date(),
    canPrice: ctx.canPrice,
    canDiscount: ctx.canDiscount,
    menu: "SALE",
  });
  const serial = await tx.item.findFirst({
    where: { id: { in: priced.lines.map((l) => l.itemId) }, useSerial: true },
    select: { code: true },
  });
  if (serial) throw new SalesError(`Item ${serial.code} memakai nomor seri. Retur dari faktur atau notanya.`);
  return writeReturn(
    tx,
    ctx,
    {
      clientKey: input.clientKey,
      source: null,
      customerId: draft.customerId,
      warehouseId: warehouse.id,
      note: draft.note,
      subtotal: sum(priced.lines.map((l) => l.goods)),
      tax: priced.tax,
      taxRate: new D(draft.taxRate),
      total: priced.total,
      otherCost,
      accounts,
      discountAccountId: null,
      offsets: await checkOffsets(tx, ctx, draft.customerId, input.offsets),
      points: { value: zero, back: 0, revoked: 0 },
      commissions: [],
      lines: priced.lines.map((l) => ({
        itemId: l.itemId,
        itemUnitId: l.itemUnitId,
        type: l.type,
        qty: new D(l.qty),
        conversion: l.conversion,
        goods: l.goods,
        revenue: l.goods,
        sourceLineId: null,
        serials: [],
      })),
      leaves: await stockNeeds(tx, priced),
    },
    refund,
  );
}

/** Simpan dokumen retur, masukkan barangnya, potong piutang, kembalikan uang dan poin, lalu jurnalkan. */
async function writeReturn(tx: Tx, ctx: Ctx, r: Ready, refund: MoneyInput | null): Promise<Posted> {
  const { branch, userId } = ctx;
  const offset = sum(r.offsets.map((o) => o.amount));
  const cash = r.total.sub(offset).sub(r.points.value);
  if (cash.isNegative())
    throw new SalesError(`Piutang yang dipotong melebihi nilai retur (${r.total.sub(r.points.value).toFixed(2)}).`);
  const given = new D(refund?.amount ?? 0);
  if (!given.eq(cash)) {
    throw new SalesError(
      cash.isZero()
        ? "Nilai retur seluruhnya memotong piutang atau kembali sebagai poin, tidak ada uang kembali."
        : `Uang yang dikembalikan harus ${cash.toFixed(2)}, yaitu kelebihan di atas piutang yang dipotong.`,
    );
  }
  const back = r.leaves.filter((l) => l.stocked && l.qty.gt(0));
  await lockStock(
    tx,
    back.map((l) => ({ itemId: l.itemId, warehouseId: r.warehouseId })),
  );
  const date = new Date();
  await assertPeriodOpen(tx, branch, date);

  const number = await nextNumber(tx, branch, "RJ", date);
  const doc = await tx.document.create({
    data: {
      number,
      type: REF,
      status: "POSTED",
      date,
      customerId: r.customerId,
      warehouseId: r.warehouseId,
      userId,
      branchId: branch.id,
      sourceId: r.source?.id ?? null,
      clientKey: r.clientKey,
      note: r.note,
      subtotal: r.subtotal,
      tax: r.tax,
      total: r.total,
      otherCost: r.otherCost,
      otherCostSeparate: r.accounts.otherCostSeparate,
      otherCostFromId: r.accounts.otherCostFromId,
      otherCostAccountId: r.accounts.otherCostAccountId,
      taxAccountId: r.accounts.taxAccountId,
      discountAccountId: r.discountAccountId,
      taxMode: r.tax.isZero() ? "NONE" : "EXCLUDE",
      taxRate: r.tax.isZero() ? zero : r.taxRate,
      sales: {
        create: (r.source?.sales ?? []).map((s, i) => ({
          salespersonId: s.salespersonId,
          position: s.position,
          commission: r.commissions[i].neg(),
          commissionSystem: s.commissionSystem,
          commissionByAmount: s.commissionByAmount,
          commissionRate: s.commissionRate,
          commissionAmount: s.commissionAmount,
        })),
      },
    },
    select: { id: true },
  });
  // price = nilai bersih per satuan (setelah semua diskon, tanpa pajak)
  const saved = await tx.documentLine.createManyAndReturn({
    data: r.lines.map((l, i) => ({
      documentId: doc.id,
      lineNo: i + 1,
      itemId: l.itemId,
      itemUnitId: l.itemUnitId,
      qty: l.qty,
      conversion: l.conversion,
      price: round2(l.goods.div(l.qty)),
      total: l.goods,
      netTotal: l.goods,
      sourceLineId: l.sourceLineId,
      serialNos: l.serials,
    })),
    select: { id: true, lineNo: true },
  });
  const lineIds = saved.sort((a, b) => a.lineNo - b.lineNo).map((s) => s.id);

  const costs = await returnGoods(tx, { branch, refType: REF, refNo: number, date }, r, back, lineIds);
  const costOf = new Map(back.map((l, i) => [l, costs[i]]));
  for (const [i, id] of lineIds.entries()) {
    const cost = sum(back.filter((l) => l.line === i).map((l) => costOf.get(l)!));
    if (!cost.isZero()) await tx.documentLine.update({ where: { id }, data: { cost } });
  }
  const parts = r.leaves.filter((l) => r.lines[l.line].type === "ASSEMBLY");
  if (parts.length > 0) {
    await tx.documentLineComponent.createMany({
      data: parts.map((l) => ({
        documentLineId: lineIds[l.line],
        componentId: l.itemId,
        qty: l.qty,
        cost: costOf.get(l) ?? zero,
      })),
    });
  }

  await tx.returnOffset.createMany({
    data: r.offsets.map((o) => ({ returnDocumentId: doc.id, targetDocumentId: o.documentId, amount: o.amount })),
  });
  if (refund) {
    await tx.payment.create({
      data: {
        number: `${number}-1`,
        date,
        direction: "OUT",
        method: refund.method,
        amount: given,
        bankId: refund.bankId,
        reference: refund.reference,
        cashAccountId: refund.cashAccountId ?? null,
        customerId: r.customerId,
        branchId: branch.id,
        userId,
        allocations: { create: { documentId: doc.id, amount: given } },
      },
    });
  }

  if (r.points.value.gt(0)) {
    await tx.payment.create({
      data: {
        number: `${number}-2`,
        date,
        direction: "OUT",
        method: "POINT",
        amount: r.points.value,
        customerId: r.customerId,
        branchId: branch.id,
        userId,
        allocations: { create: { documentId: doc.id, amount: r.points.value } },
      },
    });
  }
  if (r.source && r.customerId !== null)
    await postPoints(tx, { branch, userId, date, refNo: number }, { documentId: doc.id }, r.customerId, [
      { type: "PAY", points: r.points.back, expiresAt: expiryOf(await readPointRule(tx), date, branch.timezone) },
      { type: "EARN", points: -r.points.revoked },
    ]);

  const account = async <K extends string>(key: K) => (await mappedAccounts(tx, branch.id, [key]))[key];
  const journal: JournalLineInput[] = [];
  if (offset.gt(0)) {
    const receivable = await account("RJ_KREDIT");
    // akun yang berbeda membuat piutang di neraca tidak pernah lunas
    if (receivable !== (await account("JUAL_KREDIT")))
      throw new SalesError(
        "Akun piutang retur jual (RJ_KREDIT) harus sama dengan akun piutang penjualan (JUAL_KREDIT). Perbaiki Setting Perkiraan.",
      );
    journal.push({ accountId: receivable, credit: offset });
  }
  if (refund) journal.push({ accountId: await moneyAccount(tx, refund, () => account("RJ_TUNAI")), credit: given });
  if (r.tax.gt(0)) journal.push({ accountId: r.accounts.taxAccountId ?? (await account("RJ_PAJAK")), debit: r.tax });
  // biaya lain retur tanpa faktur: ditambahkan ke total = toko mengganti biaya pelanggan; dibayar terpisah = keluar dari kas
  if (r.otherCost.gt(0)) {
    journal.push({ accountId: r.accounts.otherCostAccountId ?? (await account("JUAL_BIAYA")), debit: r.otherCost });
    if (r.accounts.otherCostSeparate) journal.push({ accountId: r.accounts.otherCostFromId!, credit: r.otherCost });
  }
  const revenue = await revenueAccounts(
    tx,
    branch.id,
    r.lines.map((l) => ({ itemId: l.itemId, type: l.type, used: !l.revenue.isZero() })),
  );
  r.lines.forEach((l, i) => {
    if (!l.revenue.isZero()) journal.push({ accountId: revenue[i], debit: l.revenue });
  });
  // bagian diskon nota dan potongan poin yang ikut dibalik; diskon nota ke akun potongan pilihan faktur asal
  const notaDiscount = sum(r.lines.map((l) => l.revenue.sub(l.goods)));
  const pushDiscount = (accountId: number, v: Dec) => {
    if (!v.isZero()) journal.push({ accountId, ...(v.gt(0) ? { credit: v } : { debit: v.neg() }) });
  };
  if (r.discountAccountId !== null) {
    pushDiscount(r.discountAccountId, notaDiscount);
    if (!r.points.value.isZero()) pushDiscount(await account("RJ_POT"), r.points.value);
  } else if (!notaDiscount.add(r.points.value).isZero())
    pushDiscount(await account("RJ_POT"), notaDiscount.add(r.points.value));
  const accounts = await goodsAccounts(
    tx,
    branch.id,
    r.lines,
    back.filter((l) => !costOf.get(l)!.isZero()),
  );
  for (const [l, a] of accounts)
    journal.push({ accountId: a.inventory, debit: costOf.get(l)! }, { accountId: a.cogs, credit: costOf.get(l)! });
  await postJournal(tx, {
    branch,
    date,
    refType: REF,
    refNo: number,
    note: r.source ? `Retur ${number} dari ${r.source.number}` : `Retur ${number} tanpa faktur`,
    lines: journal,
  });
  if (r.source && (await hasCommissionJournal(tx, r.source.type, r.source.number)))
    await postCommission(tx, { branch, date, refType: REF, refNo: number }, "RJ", r.commissions);
  return { id: doc.id, number, total: r.total, offset, refund: cash };
}

/** Masukkan barang yang kembali. Hasilnya nilai HPP tiap barang, searah dengan `back`. */
async function returnGoods(
  tx: Tx,
  ref: { branch: SalesCtx["branch"]; refType: string; refNo: string; date: Date },
  r: Ready,
  back: Leaf[],
  lineIds: number[],
): Promise<Dec[]> {
  if (back.length === 0) return [];
  const { source, warehouseId } = r;
  const base = back.map((l) => ({
    itemId: l.itemId,
    warehouseId,
    qty: l.qty,
    docLineId: lineIds[l.line],
    serials: l.serials,
  }));
  if (source) {
    const { done } = await postStockReturn(tx, {
      ...ref,
      lines: base.map((l, i) => ({
        ...l,
        sourceRefType: source.type,
        sourceRefNo: source.number,
        sourceDocLineId: r.lines[back[i].line].sourceLineId ?? undefined,
      })),
    });
    return done.map((d) => d.provisionalValue);
  }
  const items = await tx.item.findMany({
    where: { id: { in: back.map((l) => l.itemId) } },
    select: { id: true, costPrice: true },
  });
  const cost = new Map(items.map((i) => [i.id, i.costPrice]));
  const { done } = await postStockIn(tx, {
    ...ref,
    lines: base.map((l) => ({ ...l, unitCost: cost.get(l.itemId)! })),
  });
  return done.map((d) => d.value);
}

/** Batalkan retur: barang keluar lagi dari lapisan tempat ia kembali, piutang muncul lagi, dan uang pelanggan diterima kembali. */
export async function voidSalesReturn(tx: Tx, ctx: Ctx, id: number, reason: string): Promise<void> {
  const { branch, userId } = ctx;
  await lockDocument(tx, id);
  const doc = await tx.document.findFirst({
    where: { id, branchId: branch.id, type: REF },
    include: { allocations: { include: { payment: true } }, offsetsAsReturn: { select: { targetDocumentId: true } } },
  });
  if (!doc) throw new SalesError("Retur tidak ditemukan.");
  if (doc.status !== "POSTED") throw new SalesError("Retur ini sudah dibatalkan.");
  await assertVoidable(tx, branch, doc.date);
  await lockAll(
    tx,
    ctx,
    doc.sourceId,
    doc.offsetsAsReturn.map((o) => o.targetDocumentId),
  );
  const ref = { branch, refType: REF, refNo: doc.number };
  const key = { refType_refNo: { refType: REF, refNo: doc.number } };
  if (await tx.stockPosting.findUnique({ where: key }))
    await (doc.sourceId === null ? voidStock : voidStockReturn)(tx, { ...ref, date: new Date() });
  const date = new Date();
  await tx.document.update({
    where: { id },
    data: { status: "VOID", voidedAt: date, voidedById: userId, voidReason: reason },
  });
  for (const [i, { payment: x }] of doc.allocations.entries()) {
    await tx.payment.create({
      data: {
        number: `${doc.number}-V${i + 1}`,
        date,
        direction: "IN",
        method: x.method,
        amount: x.amount,
        bankId: x.bankId,
        reference: x.reference,
        cashAccountId: x.cashAccountId,
        customerId: x.customerId,
        branchId: branch.id,
        userId,
        allocations: { create: { documentId: id, amount: x.amount } },
      },
    });
  }
  await voidPoints(tx, { branch, userId, date, refNo: doc.number }, { documentId: id });
  if (await tx.journal.findUnique({ where: key, select: { id: true } }))
    await reverseJournal(tx, { ...ref, date, note: `Batal ${doc.number}: ${reason}` });
  await voidCommission(tx, { ...ref, date, note: `Batal ${doc.number}: ${reason}` });
}
