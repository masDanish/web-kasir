// Retur pembelian: barang keluar dari lapisan faktur asalnya, hutang berkurang, dan kelebihannya dikembalikan supplier.
// Aturan sementara (belum terverifikasi di iPOS): retur wajib dari faktur; biaya lain tidak ikut diretur;
// nilai retur memotong hutang faktur itu dulu; selisih nilai retur dan biaya stok masuk HPP; tanggalnya selalu saat diposting.
import { Prisma } from "../../generated/prisma/client";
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
import { toBaseQty } from "../catalog/pricing";
import {
  INVOICE,
  lockDocument,
  lockDraft,
  moneyAccount,
  PurchaseError,
  readKey,
  type MoneyInput,
  type PurchaseCtx,
} from "./purchase";
import { payableOf } from "./purchase-invoice";
import { computePurchase } from "./purchase-pricing";
import { readSerials } from "../stock/serial";
import { lockStock, postStockOut } from "../stock/stock";
import { itemAccounts } from "../stock/stock-journal";
import { voidStock } from "../stock/stock-return";

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;
type Tx = Prisma.TransactionClient;
const REF = "PURCHASE_RETURN";
const zero = new D(0);
const round2 = (v: Dec) => v.toDecimalPlaces(2, D.ROUND_HALF_UP);

export type ReturnInput = {
  clientKey: string;
  invoiceId: number;
  warehouseId: number;
  lines: { sourceLineId: number; qty: string; serials?: string[] }[];
  note: string | null;
};
const isId = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0 && v <= 2147483647;

/** Faktur dan jumlah yang diretur saja, untuk pratinjau nilai. */
export function parseReturnLines(raw: unknown): Pick<ReturnInput, "invoiceId" | "lines"> {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  if (!isId(r.invoiceId)) throw new PurchaseError("Pilih faktur yang diretur.");
  if (!Array.isArray(r.lines) || r.lines.length === 0) throw new PurchaseError("Isi jumlah barang yang diretur.");
  const lines = r.lines.map((x: unknown) => {
    const l = (typeof x === "object" && x !== null ? x : {}) as Record<string, unknown>;
    if (!isId(l.sourceLineId)) throw new PurchaseError("Baris faktur tidak valid.");
    if (typeof l.qty !== "string" || !/^\d{1,9}(\.\d{1,4})?$/.test(l.qty) || new D(l.qty).isZero())
      throw new PurchaseError("Jumlah retur harus lebih dari 0, maksimal 4 angka desimal.");
    return { sourceLineId: l.sourceLineId, qty: l.qty, serials: readSerials(l.serials, "Barang retur", PurchaseError) };
  });
  if (new Set(lines.map((l) => l.sourceLineId)).size !== lines.length)
    throw new PurchaseError("Baris faktur yang sama diisi lebih dari sekali.");
  return { invoiceId: r.invoiceId, lines };
}

export function parseReturn(raw: unknown): ReturnInput {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const { invoiceId, lines } = parseReturnLines(raw);
  if (!isId(r.warehouseId)) throw new PurchaseError("Pilih gudang.");
  return {
    clientKey: readKey(r.clientKey),
    invoiceId,
    warehouseId: r.warehouseId,
    lines,
    note: typeof r.note === "string" ? r.note.trim().slice(0, 200) || null : null,
  };
}

export type ReturnableLine = {
  id: number;
  itemId: number;
  itemUnitId: number;
  code: string;
  name: string;
  unitName: string;
  stocked: boolean;
  qty: Dec;
  conversion: Dec;
  returnedQty: Dec;
  returnedGoods: Dec; // dari retur yang masih berlaku
  goods: Dec;
  tax: Dec;
  unitCost: Dec;
  useSerial: boolean;
  serials: string[]; // nomor seri baris faktur yang belum diretur
};
export type Returnable = {
  invoiceNumber: string;
  supplierId: number | null;
  warehouseId: number | null;
  taxRate: Dec;
  returnedTax: Dec;
  debt: Dec;
  lines: ReturnableLine[];
};

/** Isi faktur dan sisa yang masih bisa diretur. */
export async function loadReturnable(db: Tx, branchId: number, invoiceId: number): Promise<Returnable> {
  const doc = await db.document.findFirst({
    where: { id: invoiceId, branchId, type: "PURCHASE" },
    include: { lines: { orderBy: { lineNo: "asc" }, include: { item: true, itemUnit: { include: { unit: true } } } } },
  });
  if (!doc) throw new PurchaseError("Faktur tidak ditemukan.");
  if (doc.status !== "POSTED") throw new PurchaseError("Hanya faktur yang sudah diposting yang bisa diretur.");
  const prior = await db.document.findMany({
    where: { sourceId: invoiceId, type: "PURCHASE_RETURN", status: "POSTED" },
    include: { lines: true },
  });
  const priorLines = prior.flatMap((p) => p.lines);
  // hitungan faktur yang sama persis dengan saat posting, dari angka yang tersimpan
  const calc = computePurchase({
    lines: doc.lines.map((l) => ({
      qty: l.qty,
      conversion: l.conversion,
      price: l.price,
      discount: l.discount,
      stocked: l.item.type === "GOODS",
    })),
    discount: doc.discount,
    otherCost: doc.otherCost,
    taxMode: doc.taxMode,
    taxRate: doc.taxRate,
  });
  return {
    invoiceNumber: doc.number,
    supplierId: doc.supplierId,
    warehouseId: doc.warehouseId,
    taxRate: doc.taxRate,
    returnedTax: prior.reduce((s, p) => s.add(p.tax), zero),
    debt: (await payableOf(db, invoiceId)).balance,
    lines: doc.lines.map((l, i) => {
      const mine = priorLines.filter((p) => p.sourceLineId === l.id);
      return {
        id: l.id,
        itemId: l.itemId,
        itemUnitId: l.itemUnitId,
        code: l.item.code,
        name: l.item.name,
        unitName: l.itemUnit.unit.name,
        stocked: l.item.type === "GOODS",
        qty: l.qty,
        conversion: l.conversion,
        returnedQty: mine.reduce((s, p) => s.add(p.qty), zero),
        returnedGoods: mine.reduce((s, p) => s.add(p.total), zero),
        goods: calc.lines[i].goods,
        tax: calc.lines[i].tax,
        unitCost: calc.lines[i].unitCost,
        useSerial: l.item.useSerial,
        serials: l.serialNos.filter((n) => !mine.some((p) => p.serialNos.includes(n))),
      };
    }),
  };
}

export type ReturnQuote = {
  lines: { source: ReturnableLine; qty: Dec; baseQty: Dec; goods: Dec; serials: string[] }[];
  subtotal: Dec;
  tax: Dec;
  total: Dec;
  offset: Dec;
  refund: Dec;
};

/**
 * Hitung nilai retur. Nilai dihitung kumulatif lalu dikurangi retur sebelumnya,
 * sehingga meretur habis sedikit demi sedikit selalu berjumlah tepat sama dengan nilai barang di faktur.
 */
export function quoteReturn(
  inv: Returnable,
  wanted: { sourceLineId: number; qty: string; serials?: string[] }[],
): ReturnQuote {
  const lines = wanted.map((w) => {
    const source = inv.lines.find((l) => l.id === w.sourceLineId);
    if (!source) throw new PurchaseError(`Barang tidak ada di faktur ${inv.invoiceNumber}.`);
    const qty = new D(w.qty);
    const left = source.qty.sub(source.returnedQty);
    if (qty.gt(left))
      throw new PurchaseError(
        `Item ${source.code}: jumlah retur melebihi sisa yang bisa diretur (${left.toString()}).`,
      );
    const baseQty = toBaseQty(qty, source.conversion);
    if (!baseQty.eq(baseQty.toDecimalPlaces(4)))
      throw new PurchaseError(`Item ${source.code}: jumlah dalam satuan dasar lebih dari 4 angka desimal.`);
    const upTo = round2(source.goods.mul(source.returnedQty.add(qty)).div(source.qty));
    // kelengkapan serial diperiksa mesin stok; di sini hanya asalnya
    const serials = w.serials ?? [];
    const foreign = serials.find((n) => !source.serials.includes(n));
    if (foreign)
      throw new PurchaseError(
        `Item ${source.code}: nomor seri ${foreign} bukan dari baris faktur ini atau sudah diretur.`,
      );
    return { source, qty, baseQty, serials, goods: D.max(upTo.sub(source.returnedGoods), zero) };
  });
  const taxUpTo = inv.lines.reduce((s, l) => {
    const now = lines.find((x) => x.source.id === l.id)?.qty ?? zero;
    return s.add(l.tax.mul(l.returnedQty.add(now)).div(l.qty));
  }, zero);
  const tax = D.max(round2(taxUpTo).sub(inv.returnedTax), zero);
  const subtotal = lines.reduce((s, l) => s.add(l.goods), zero);
  const total = subtotal.add(tax);
  const offset = D.min(total, D.max(inv.debt, zero));
  return { lines, subtotal, tax, total, offset, refund: total.sub(offset) };
}

/**
 * Posting retur. refund = uang yang dikembalikan supplier; wajib tepat sama dengan kelebihan di atas sisa hutang,
 * jadi bila hutang berubah sejak layar dibuka, retur ditolak dan pengguna memeriksa ulang.
 */
export async function postReturn(
  tx: Tx,
  ctx: PurchaseCtx,
  input: ReturnInput,
  refund: MoneyInput | null,
): Promise<{ id: number; number: string; total: Dec; offset: Dec; refund: Dec }> {
  const { branch, userId } = ctx;
  await advisoryLock(tx, `beli:${input.clientKey}`);
  const twin = await tx.document.findUnique({
    where: { clientKey: input.clientKey },
    include: { offsetsAsReturn: true },
  });
  if (twin) {
    if (
      twin.type !== "PURCHASE_RETURN" ||
      twin.branchId !== branch.id ||
      twin.userId !== userId ||
      twin.sourceId !== input.invoiceId
    )
      throw new PurchaseError("Kunci dokumen sudah dipakai, muat ulang halaman.");
    if (twin.status === "VOID")
      throw new PurchaseError("Retur ini sudah dibatalkan. Muat ulang halaman untuk retur baru.");
    const offset = twin.offsetsAsReturn.reduce((s, o) => s.add(o.amount), zero);
    return { id: twin.id, number: twin.number, total: twin.total, offset, refund: twin.total.sub(offset) };
  }
  await lockDraft(tx, ctx, INVOICE, input.invoiceId);
  const inv = await loadReturnable(tx, branch.id, input.invoiceId);
  const q = quoteReturn(inv, input.lines);
  const given = new D(refund?.amount ?? 0);
  if (!given.eq(q.refund)) {
    throw new PurchaseError(
      q.refund.isZero()
        ? "Nilai retur seluruhnya memotong hutang, tidak ada uang kembali."
        : `Uang yang dikembalikan supplier harus ${q.refund.toFixed(2)}, yaitu kelebihan di atas sisa hutang.`,
    );
  }
  const warehouse = await tx.warehouse.findFirst({
    where: { id: input.warehouseId, branchId: branch.id, active: true },
    select: { id: true, name: true },
  });
  if (!warehouse) throw new PurchaseError("Gudang tidak ditemukan atau bukan milik cabang ini.");

  const out = q.lines.filter((l) => l.source.stocked);
  await lockStock(
    tx,
    out.map((l) => ({ itemId: l.source.itemId, warehouseId: warehouse.id })),
  );
  // berbeda dengan penjualan, retur tidak boleh membuat stok minus: barangnya harus ada untuk dikirim balik
  const need = new Map<number, { code: string; qty: Dec }>();
  for (const l of out)
    need.set(l.source.itemId, { code: l.source.code, qty: (need.get(l.source.itemId)?.qty ?? zero).add(l.baseQty) });
  const balances = await tx.stockBalance.findMany({
    where: { warehouseId: warehouse.id, itemId: { in: [...need.keys()] } },
  });
  for (const [itemId, n] of need) {
    const have = balances.find((b) => b.itemId === itemId)?.qty ?? zero;
    if (n.qty.gt(have))
      throw new PurchaseError(
        `Item ${n.code}: stok di ${warehouse.name} hanya ${have.toString()}, kurang untuk diretur ${n.qty.toString()}.`,
      );
  }
  const date = new Date();
  await assertPeriodOpen(tx, branch, date);

  const number = await nextNumber(tx, branch, "RB", date);
  const doc = await tx.document.create({
    data: {
      number,
      type: "PURCHASE_RETURN",
      status: "POSTED",
      date,
      supplierId: inv.supplierId,
      warehouseId: warehouse.id,
      userId,
      branchId: branch.id,
      sourceId: input.invoiceId,
      clientKey: input.clientKey,
      note: input.note,
      subtotal: q.subtotal,
      tax: q.tax,
      total: q.total,
      taxMode: q.tax.isZero() ? "NONE" : "EXCLUDE",
      taxRate: q.tax.isZero() ? zero : inv.taxRate,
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
    select: { id: true, sourceLineId: true },
  });
  const lineOf = new Map(saved.map((s) => [s.sourceLineId, s.id]));

  const stock =
    out.length === 0
      ? []
      : (
          await postStockOut(tx, {
            branch,
            refType: REF,
            refNo: number,
            date,
            lines: out.map((l) => ({
              itemId: l.source.itemId,
              warehouseId: warehouse.id,
              qty: l.baseQty,
              docLineId: lineOf.get(l.source.id),
              serials: l.serials,
              preferLayer: { refType: "PURCHASE", refNo: inv.invoiceNumber, unitCost: l.source.unitCost },
            })),
          })
        ).done;
  const costOf = new Map(out.map((l, i) => [l.source.id, stock[i].totalCost]));
  for (const [sourceLineId, cost] of costOf)
    await tx.documentLine.update({ where: { id: lineOf.get(sourceLineId)! }, data: { cost } });

  if (q.offset.gt(0))
    await tx.returnOffset.create({
      data: { returnDocumentId: doc.id, targetDocumentId: input.invoiceId, amount: q.offset },
    });
  if (refund) {
    await tx.payment.create({
      data: {
        number: `${number}-1`,
        date,
        direction: "IN",
        method: refund.method,
        amount: given,
        bankId: refund.bankId,
        reference: refund.reference,
        supplierId: inv.supplierId,
        branchId: branch.id,
        userId,
        allocations: { create: { documentId: doc.id, amount: given } },
      },
    });
  }

  const acc = await itemAccounts(
    tx,
    branch.id,
    q.lines.map((l) => l.source.itemId),
  );
  const account = async (key: "RB_KREDIT" | "RB_TUNAI" | "RB_PAJAK") =>
    (await mappedAccounts(tx, branch.id, [key]))[key];
  const lines: JournalLineInput[] = [];
  if (q.offset.gt(0)) lines.push({ accountId: await account("RB_KREDIT"), debit: q.offset });
  if (refund) lines.push({ accountId: await moneyAccount(tx, refund, () => account("RB_TUNAI")), debit: given });
  if (q.tax.gt(0)) lines.push({ accountId: await account("RB_PAJAK"), credit: q.tax });
  for (const l of q.lines) {
    const a = acc.get(l.source.itemId)!;
    const cost = costOf.get(l.source.id) ?? zero;
    const diff = l.goods.sub(cost); // biaya lain yang tidak kembali, atau barang diambil dari lapisan berbiaya lain
    lines.push({ accountId: a.inventory, credit: cost });
    lines.push(diff.isNegative() ? { accountId: a.cogs, debit: diff.neg() } : { accountId: a.cogs, credit: diff });
  }
  await postJournal(tx, {
    branch,
    date,
    refType: REF,
    refNo: number,
    note: `Retur ${number} dari faktur ${inv.invoiceNumber}`,
    lines,
  });
  return { id: doc.id, number, total: q.total, offset: q.offset, refund: q.refund };
}

/** Batalkan retur: barang kembali ke lapisan asalnya, hutang muncul lagi, dan uang supplier dikembalikan. */
export async function voidReturn(tx: Tx, ctx: PurchaseCtx, id: number, reason: string): Promise<void> {
  const { branch, userId } = ctx;
  await lockDocument(tx, id);
  const doc = await tx.document.findFirst({
    where: { id, branchId: branch.id, type: "PURCHASE_RETURN" },
    include: { allocations: { include: { payment: true } } },
  });
  if (!doc) throw new PurchaseError("Retur tidak ditemukan.");
  if (doc.status !== "POSTED") throw new PurchaseError("Retur ini sudah dibatalkan.");
  await assertVoidable(tx, branch, doc.date);
  await lockDocument(tx, doc.sourceId!);
  const goods = await tx.stockMovement.findMany({
    where: { refType: REF, refNo: doc.number },
    select: { itemId: true, warehouseId: true },
  });
  await lockStock(tx, goods);
  const date = new Date();
  if (goods.length > 0) await voidStock(tx, { branch, refType: REF, refNo: doc.number, date });
  await tx.document.update({
    where: { id },
    data: { status: "VOID", voidedAt: date, voidedById: userId, voidReason: reason },
  });
  for (const { payment: x } of doc.allocations) {
    await tx.payment.create({
      data: {
        number: `${doc.number}-V1`,
        date,
        direction: "OUT",
        method: x.method,
        amount: x.amount,
        bankId: x.bankId,
        reference: x.reference,
        supplierId: x.supplierId,
        branchId: branch.id,
        userId,
        allocations: { create: { documentId: id, amount: x.amount } },
      },
    });
  }
  await reverseJournal(tx, { branch, date, refType: REF, refNo: doc.number, note: `Batal ${doc.number}: ${reason}` });
}
