// Retur jual untuk faktur dan nota kasir: barang kembali dengan harga dan HPP transaksi asal, piutang berkurang, kelebihannya dikembalikan.
// Aturan sementara (belum terverifikasi di iPOS): retur wajib dari faktur atau nota; barang kembali ke gudang asal; biaya lain tidak ikut
// dikembalikan; nilai retur memotong piutang faktur itu dulu; uang kembali tidak lewat laci shift; komisi sales ikut dikurangi.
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
import { lockDocument, moneyAccount, readKey, type MoneyInput } from "../purchase/purchase";
import { parseReturnLines } from "../purchase/purchase-return";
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
import { receivableFrom, receivableSelect } from "./receivable";
import { goodsAccounts, revenueAccounts, type Leaf } from "./sale-goods";
import { hasCommissionJournal, postCommission, voidCommission } from "./commission-journal";
import { returnedCommission } from "./commission";
import { SalesError, type SalesCtx } from "./sales";
import { lockStock } from "../stock/stock";
import { postStockReturn, voidStockReturn } from "../stock/stock-return";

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
  note: string | null;
};

export function parseSalesReturn(raw: unknown): SalesReturnInput {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  return {
    clientKey: readKey(r.clientKey),
    ...parseReturnLines(raw),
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

/**
 * Posting retur. refund = uang yang dikembalikan ke pelanggan; wajib tepat sama dengan kelebihan di atas sisa piutang,
 * jadi bila piutang berubah sejak layar dibuka, retur ditolak dan pengguna memeriksa ulang.
 * Urutan kunci: kunci klien, penjualan asal, stok, lalu nomor.
 */
export async function postSalesReturn(
  tx: Tx,
  ctx: Ctx,
  input: SalesReturnInput,
  refund: MoneyInput | null,
): Promise<{ id: number; number: string; total: Dec; offset: Dec; refund: Dec }> {
  const { branch, userId } = ctx;
  await advisoryLock(tx, `jual:${input.clientKey}`);
  const twin = await tx.document.findUnique({
    where: { clientKey: input.clientKey },
    include: { offsetsAsReturn: true, allocations: { include: { payment: true } } },
  });
  if (twin) {
    if (twin.type !== REF || twin.branchId !== branch.id || twin.userId !== userId || twin.sourceId !== input.invoiceId)
      throw new SalesError("Kunci dokumen sudah dipakai, muat ulang halaman.");
    if (twin.status === "VOID")
      throw new SalesError("Retur ini sudah dibatalkan. Muat ulang halaman untuk retur baru.");
    const offset = sum(twin.offsetsAsReturn.map((o) => o.amount));
    const cash = sum(twin.allocations.filter((a) => a.payment.method !== "POINT").map((a) => a.amount));
    return { id: twin.id, number: twin.number, total: twin.total, offset, refund: cash };
  }
  await lockSource(tx, ctx, input.invoiceId);
  const sold = await loadSold(tx, branch.id, input.invoiceId);
  const q = quoteSalesReturn(sold, input.lines);
  const given = new D(refund?.amount ?? 0);
  if (!given.eq(q.refund)) {
    throw new SalesError(
      q.refund.isZero()
        ? "Nilai retur seluruhnya memotong piutang atau kembali sebagai poin, tidak ada uang kembali."
        : `Uang yang dikembalikan harus ${q.refund.toFixed(2)}, yaitu kelebihan di atas sisa piutang.`,
    );
  }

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
  const back = leaves.filter((l) => l.stocked && l.qty.gt(0));
  await lockStock(
    tx,
    back.map((l) => ({ itemId: l.itemId, warehouseId: sold.warehouseId })),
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
      customerId: sold.customerId,
      warehouseId: sold.warehouseId,
      userId,
      branchId: branch.id,
      sourceId: sold.id,
      clientKey: input.clientKey,
      note: input.note,
      subtotal: q.subtotal,
      tax: q.tax,
      total: q.total,
      taxMode: q.tax.isZero() ? "NONE" : "EXCLUDE",
      taxRate: q.tax.isZero() ? zero : sold.taxRate,
      sales: {
        create: sold.sales.map((s, i) => ({
          salespersonId: s.salespersonId,
          position: s.position,
          commission: q.commissions[i].neg(),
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
    data: q.lines.map((l, i) => ({
      documentId: doc.id,
      lineNo: i + 1,
      itemId: l.source.itemId,
      itemUnitId: l.source.itemUnitId,
      qty: l.qty,
      conversion: l.source.conversion,
      price: round2(l.goods.div(l.qty)),
      total: l.goods,
      netTotal: l.goods,
      sourceLineId: l.source.id,
      serialNos: l.serials,
    })),
    select: { id: true, lineNo: true },
  });
  const lineIds = saved.sort((a, b) => a.lineNo - b.lineNo).map((s) => s.id);

  const stock =
    back.length === 0
      ? []
      : (
          await postStockReturn(tx, {
            branch,
            refType: REF,
            refNo: number,
            date,
            lines: back.map((l) => ({
              itemId: l.itemId,
              warehouseId: sold.warehouseId,
              qty: l.qty,
              docLineId: lineIds[l.line],
              serials: l.serials,
              sourceRefType: sold.type,
              sourceRefNo: sold.number,
              sourceDocLineId: q.lines[l.line].source.id,
            })),
          })
        ).done;
  const costOf = new Map(back.map((l, i) => [l, stock[i].provisionalValue]));
  for (const [i, id] of lineIds.entries()) {
    const cost = sum(back.filter((l) => l.line === i).map((l) => costOf.get(l)!));
    if (!cost.isZero()) await tx.documentLine.update({ where: { id }, data: { cost } });
  }
  const parts = leaves.filter((l) => q.lines[l.line].source.type === "ASSEMBLY");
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

  if (q.offset.gt(0))
    await tx.returnOffset.create({ data: { returnDocumentId: doc.id, targetDocumentId: sold.id, amount: q.offset } });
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
        customerId: sold.customerId,
        branchId: branch.id,
        userId,
        allocations: { create: { documentId: doc.id, amount: given } },
      },
    });
  }

  if (q.pointValue.gt(0)) {
    await tx.payment.create({
      data: {
        number: `${number}-2`,
        date,
        direction: "OUT",
        method: "POINT",
        amount: q.pointValue,
        customerId: sold.customerId,
        branchId: branch.id,
        userId,
        allocations: { create: { documentId: doc.id, amount: q.pointValue } },
      },
    });
  }
  if (sold.customerId !== null)
    await postPoints(tx, { branch, userId, date, refNo: number }, { documentId: doc.id }, sold.customerId, [
      { type: "PAY", points: q.pointsBack, expiresAt: expiryOf(await readPointRule(tx), date, branch.timezone) },
      { type: "EARN", points: -q.pointsRevoked },
    ]);

  const account = async <K extends string>(key: K) => (await mappedAccounts(tx, branch.id, [key]))[key];
  const journal: JournalLineInput[] = [];
  if (q.offset.gt(0)) {
    const receivable = await account("RJ_KREDIT");
    // akun yang berbeda membuat piutang di neraca tidak pernah lunas
    if (receivable !== (await account("JUAL_KREDIT")))
      throw new SalesError(
        "Akun piutang retur jual (RJ_KREDIT) harus sama dengan akun piutang penjualan (JUAL_KREDIT). Perbaiki Setting Perkiraan.",
      );
    journal.push({ accountId: receivable, credit: q.offset });
  }
  if (refund) journal.push({ accountId: await moneyAccount(tx, refund, () => account("RJ_TUNAI")), credit: given });
  if (q.tax.gt(0)) journal.push({ accountId: await account("RJ_PAJAK"), debit: q.tax });
  const revenue = await revenueAccounts(
    tx,
    branch.id,
    q.lines.map((l) => ({ itemId: l.source.itemId, type: l.source.type, used: !l.revenue.isZero() })),
  );
  q.lines.forEach((l, i) => {
    if (!l.revenue.isZero()) journal.push({ accountId: revenue[i], debit: l.revenue });
  });
  // bagian diskon nota dan potongan poin yang ikut dibalik
  const discount = sum(q.lines.map((l) => l.revenue.sub(l.goods))).add(q.pointValue);
  if (!discount.isZero())
    journal.push({
      accountId: await account("RJ_POT"),
      ...(discount.gt(0) ? { credit: discount } : { debit: discount.neg() }),
    });
  const accounts = await goodsAccounts(
    tx,
    branch.id,
    q.lines.map((l) => l.source),
    back.filter((l) => !costOf.get(l)!.isZero()),
  );
  for (const [l, a] of accounts)
    journal.push({ accountId: a.inventory, debit: costOf.get(l)! }, { accountId: a.cogs, credit: costOf.get(l)! });
  await postJournal(tx, {
    branch,
    date,
    refType: REF,
    refNo: number,
    note: `Retur ${number} dari ${sold.number}`,
    lines: journal,
  });
  if (await hasCommissionJournal(tx, sold.type, sold.number))
    await postCommission(tx, { branch, date, refType: REF, refNo: number }, "RJ", q.commissions);
  return { id: doc.id, number, total: q.total, offset: q.offset, refund: q.refund };
}

/** Batalkan retur: barang keluar lagi dari lapisan tempat ia kembali, piutang muncul lagi, dan uang pelanggan diterima kembali. */
export async function voidSalesReturn(tx: Tx, ctx: Ctx, id: number, reason: string): Promise<void> {
  const { branch, userId } = ctx;
  await lockDocument(tx, id);
  const doc = await tx.document.findFirst({
    where: { id, branchId: branch.id, type: REF },
    include: { allocations: { include: { payment: true } } },
  });
  if (!doc) throw new SalesError("Retur tidak ditemukan.");
  if (doc.status !== "POSTED") throw new SalesError("Retur ini sudah dibatalkan.");
  await assertVoidable(tx, branch, doc.date);
  await lockSource(tx, ctx, doc.sourceId!);
  const ref = { branch, refType: REF, refNo: doc.number };
  const key = { refType_refNo: { refType: REF, refNo: doc.number } };
  if (await tx.stockPosting.findUnique({ where: key })) await voidStockReturn(tx, { ...ref, date: new Date() });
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
