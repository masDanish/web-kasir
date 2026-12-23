// Retur pembelian: barang keluar dari lapisan faktur asalnya, hutang berkurang, dan kelebihannya dikembalikan supplier.
// Dari faktur: nilainya menurut faktur dan memotong hutang faktur itu dulu. Tanpa faktur (seperti iPOS): supplier, barang, dan
// harganya dipilih sendiri. Keduanya bisa memotong faktur lain milik supplier yang sama; sisanya uang kembali.
// Aturan sementara (belum terverifikasi di iPOS): biaya lain tidak ikut diretur; selisih nilai retur dan biaya stok masuk HPP;
// tanggalnya selalu saat diposting.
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
  checkDocAccounts,
  INVOICE,
  lockDocument,
  lockDraft,
  moneyAccount,
  parseDraft,
  priceDraft,
  PurchaseError,
  readKey,
  readMoney,
  NO_ACCOUNTS,
  type DocAccounts,
  type DraftInput,
  type MoneyInput,
  type PurchaseCtx,
  guardAccounts,
  guardDiscounts,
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

/** Hutang lain milik supplier yang sama yang ikut dipotong. */
export type Offset = { documentId: number; amount: string };
export type ReturnInput = {
  clientKey: string;
  invoiceId: number;
  offsets?: Offset[];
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

export function readOffsets(raw: unknown): Offset[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > 200) throw new PurchaseError("Faktur yang dipotong tidak valid.");
  const list = raw.map((x: unknown) => {
    const l = (typeof x === "object" && x !== null ? x : {}) as Record<string, unknown>;
    if (!isId(l.documentId)) throw new PurchaseError("Faktur yang dipotong tidak valid.");
    const amount = readMoney(l.amount, "Potongan hutang");
    if (new D(amount).isZero()) throw new PurchaseError("Potongan hutang harus lebih dari 0.");
    return { documentId: l.documentId, amount };
  });
  if (new Set(list.map((l) => l.documentId)).size !== list.length)
    throw new PurchaseError("Ada faktur yang dipotong dua kali.");
  return list;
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
    offsets: readOffsets(r.offsets),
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
      discountPerUnit: l.discountPerUnit,
      stocked: l.item.type === "GOODS",
    })),
    discount: doc.discount,
    otherCost: doc.otherCost,
    otherCostSeparate: doc.otherCostSeparate,
    otherCostExpensed: doc.otherCostAccountId !== null,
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

type Posted = { id: number; number: string; total: Dec; offset: Dec; refund: Dec };
type Ready = {
  clientKey: string;
  source: { id: number; number: string } | null; // faktur asal
  supplierId: number | null;
  warehouseId: number;
  note: string | null;
  subtotal: Dec;
  tax: Dec;
  taxRate: Dec;
  total: Dec;
  // hanya retur tanpa faktur (ikut iPOS): diskon nota, biaya lain, dan akun pilihan; retur dari faktur mengikuti fakturnya
  discount?: string | null;
  otherCost?: Dec;
  accounts?: DocAccounts;
  offsets: { documentId: number; amount: Dec }[];
  lines: {
    itemId: number;
    itemUnitId: number;
    code: string;
    stocked: boolean;
    conversion: Dec;
    qty: Dec;
    baseQty: Dec;
    goods: Dec; // nilai bersih tanpa pajak
    serials: string[];
    sourceLineId: number | null;
    unitCost?: Dec; // biaya lapisan faktur asal
  }[];
};
const sumOf = (list: { amount: Dec }[]) => list.reduce((s, x) => s.add(x.amount), zero);

/** Retur yang sudah tersimpan dengan kunci klien yang sama, atau null. */
async function findTwin(tx: Tx, ctx: PurchaseCtx, clientKey: string, sourceId: number | null): Promise<Posted | null> {
  const twin = await tx.document.findUnique({ where: { clientKey }, include: { offsetsAsReturn: true } });
  if (!twin) return null;
  if (
    twin.type !== "PURCHASE_RETURN" ||
    twin.branchId !== ctx.branch.id ||
    twin.userId !== ctx.userId ||
    twin.sourceId !== sourceId
  )
    throw new PurchaseError("Kunci dokumen sudah dipakai, muat ulang halaman.");
  if (twin.status === "VOID")
    throw new PurchaseError("Retur ini sudah dibatalkan. Muat ulang halaman untuk retur baru.");
  const offset = sumOf(twin.offsetsAsReturn);
  return { id: twin.id, number: twin.number, total: twin.total, offset, refund: twin.total.sub(offset) };
}

/** Periksa faktur lain yang dipotong. Semua fakturnya harus sudah dikunci pemanggil. */
async function checkOffsets(tx: Tx, ctx: PurchaseCtx, supplierId: number | null, offsets: Offset[]) {
  const out: Ready["offsets"] = [];
  for (const o of offsets) {
    const doc = await tx.document.findFirst({
      where: {
        id: o.documentId,
        branchId: ctx.branch.id,
        supplierId: supplierId ?? 0,
        type: { in: ["PURCHASE", "OPENING_PAYABLE"] },
        status: "POSTED",
      },
      select: { number: true },
    });
    if (!doc) throw new PurchaseError("Ada faktur yang bukan milik supplier atau cabang ini, atau sudah dibatalkan.");
    const { balance } = await payableOf(tx, o.documentId);
    const amount = new D(o.amount);
    if (amount.gt(balance))
      throw new PurchaseError(`Faktur ${doc.number}: potongan melebihi sisa hutang (${balance.toFixed(2)}).`);
    out.push({ documentId: o.documentId, amount });
  }
  return out;
}

/** Kunci beberapa faktur dengan urutan tetap (id naik), supaya dua transaksi yang berbagi faktur tidak saling menunggu. */
async function lockInvoices(tx: Tx, ids: number[]) {
  for (const id of [...new Set(ids)].sort((a, b) => a - b)) await lockDocument(tx, id);
}

/**
 * Posting retur dari faktur. refund = uang yang dikembalikan supplier; wajib tepat sama dengan kelebihan di atas hutang
 * yang dipotong, jadi bila hutang berubah sejak layar dibuka, retur ditolak dan pengguna memeriksa ulang.
 */
export async function postReturn(
  tx: Tx,
  ctx: PurchaseCtx,
  input: ReturnInput,
  refund: MoneyInput | null,
): Promise<Posted> {
  await advisoryLock(tx, `beli:${input.clientKey}`);
  const twin = await findTwin(tx, ctx, input.clientKey, input.invoiceId);
  if (twin) return twin;
  const others = input.offsets ?? [];
  await lockInvoices(tx, [input.invoiceId, ...others.map((o) => o.documentId)]);
  await lockDraft(tx, ctx, INVOICE, input.invoiceId);
  const inv = await loadReturnable(tx, ctx.branch.id, input.invoiceId);
  const q = quoteReturn(inv, input.lines);
  if (others.some((o) => o.documentId === input.invoiceId))
    throw new PurchaseError("Hutang faktur asal sudah dipotong otomatis.");
  const offsets = await checkOffsets(tx, ctx, inv.supplierId, others);
  if (q.offset.gt(0)) offsets.unshift({ documentId: input.invoiceId, amount: q.offset });
  return writeReturn(
    tx,
    ctx,
    {
      clientKey: input.clientKey,
      source: { id: input.invoiceId, number: inv.invoiceNumber },
      supplierId: inv.supplierId,
      warehouseId: input.warehouseId,
      note: input.note,
      subtotal: q.subtotal,
      tax: q.tax,
      taxRate: inv.taxRate,
      total: q.total,
      offsets,
      lines: q.lines.map((l) => ({
        itemId: l.source.itemId,
        itemUnitId: l.source.itemUnitId,
        code: l.source.code,
        stocked: l.source.stocked,
        conversion: l.source.conversion,
        qty: l.qty,
        baseQty: l.baseQty,
        goods: l.goods,
        serials: l.serials,
        sourceLineId: l.source.id,
        unitCost: l.source.unitCost,
      })),
    },
    refund,
  );
}

export type FreeReturnInput = { clientKey: string; draft: DraftInput; offsets: Offset[] };
export function parseFreeReturn(raw: unknown): FreeReturnInput {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const draft = parseDraft(raw);
  return {
    clientKey: readKey(r.clientKey),
    draft: { ...draft, lines: draft.lines.map((l) => ({ ...l, sourceLineId: null })) },
    offsets: readOffsets(r.offsets),
  };
}

/** Posting retur tanpa faktur: harga diketik pengguna, barang diambil menurut FIFO, hutang yang dipotong dipilih sendiri. */
export async function postFreeReturn(
  tx: Tx,
  ctx: PurchaseCtx,
  input: FreeReturnInput,
  refund: MoneyInput | null,
): Promise<Posted> {
  await advisoryLock(tx, `beli:${input.clientKey}`);
  const twin = await findTwin(tx, ctx, input.clientKey, null);
  if (twin) return twin;
  await lockInvoices(
    tx,
    input.offsets.map((o) => o.documentId),
  );
  const { draft } = input;
  guardAccounts(draft.accounts);
  guardDiscounts(draft);
  await checkDocAccounts(tx, ctx.branch.id, draft.accounts);
  const priced = await priceDraft(tx, ctx, draft);
  return writeReturn(
    tx,
    ctx,
    {
      clientKey: input.clientKey,
      source: null,
      supplierId: draft.supplierId,
      warehouseId: draft.warehouseId,
      note: draft.note,
      subtotal: priced.subtotal,
      tax: priced.tax,
      taxRate: new D(draft.taxRate),
      total: priced.total,
      discount: draft.discount,
      otherCost: priced.otherCost,
      accounts: draft.accounts,
      offsets: await checkOffsets(tx, ctx, draft.supplierId, input.offsets),
      lines: draft.lines.map((l, i) => ({
        itemId: priced.items[i].itemId,
        itemUnitId: l.itemUnitId,
        code: priced.items[i].code,
        stocked: priced.items[i].type === "GOODS",
        conversion: priced.items[i].conversion,
        qty: new D(l.qty),
        baseQty: priced.lines[i].baseQty,
        goods: priced.lines[i].goods,
        serials: l.serials ?? [],
        sourceLineId: null,
      })),
    },
    refund,
  );
}

/** Simpan dokumen retur, keluarkan barangnya, potong hutang, terima uang kembali, dan jurnalkan. */
async function writeReturn(tx: Tx, ctx: PurchaseCtx, r: Ready, refund: MoneyInput | null): Promise<Posted> {
  const { branch, userId } = ctx;
  const offset = sumOf(r.offsets);
  const back = r.total.sub(offset);
  if (back.isNegative()) throw new PurchaseError(`Hutang yang dipotong melebihi nilai retur (${r.total.toFixed(2)}).`);
  const given = new D(refund?.amount ?? 0);
  if (!given.eq(back)) {
    throw new PurchaseError(
      back.isZero()
        ? "Nilai retur seluruhnya memotong hutang, tidak ada uang kembali."
        : `Uang yang dikembalikan supplier harus ${back.toFixed(2)}, yaitu kelebihan di atas hutang yang dipotong.`,
    );
  }
  const warehouse = await tx.warehouse.findFirst({
    where: { id: r.warehouseId, branchId: branch.id, active: true },
    select: { id: true, name: true },
  });
  if (!warehouse) throw new PurchaseError("Gudang tidak ditemukan atau bukan milik cabang ini.");

  const lines = r.lines.map((l, i) => ({ ...l, lineNo: i + 1 }));
  const out = lines.filter((l) => l.stocked);
  await lockStock(
    tx,
    out.map((l) => ({ itemId: l.itemId, warehouseId: warehouse.id })),
  );
  // berbeda dengan penjualan, retur tidak boleh membuat stok minus: barangnya harus ada untuk dikirim balik
  const need = new Map<number, { code: string; qty: Dec }>();
  for (const l of out) need.set(l.itemId, { code: l.code, qty: (need.get(l.itemId)?.qty ?? zero).add(l.baseQty) });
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
      supplierId: r.supplierId,
      warehouseId: warehouse.id,
      userId,
      branchId: branch.id,
      sourceId: r.source?.id ?? null,
      clientKey: r.clientKey,
      note: r.note,
      subtotal: r.subtotal,
      tax: r.tax,
      total: r.total,
      taxMode: r.tax.isZero() ? "NONE" : "EXCLUDE",
      taxRate: r.tax.isZero() ? zero : r.taxRate,
      discount: r.discount ?? null,
      otherCost: r.otherCost ?? zero,
      ...(r.accounts ?? {}),
    },
    select: { id: true },
  });
  // price = nilai bersih per satuan (setelah semua diskon, tanpa pajak)
  const saved = await tx.documentLine.createManyAndReturn({
    data: lines.map((l) => ({
      documentId: doc.id,
      lineNo: l.lineNo,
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
  const lineOf = new Map(saved.map((s) => [s.lineNo, s.id]));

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
              itemId: l.itemId,
              warehouseId: warehouse.id,
              qty: l.baseQty,
              docLineId: lineOf.get(l.lineNo),
              serials: l.serials,
              ...(r.source &&
                l.unitCost && { preferLayer: { refType: "PURCHASE", refNo: r.source.number, unitCost: l.unitCost } }),
            })),
          })
        ).done;
  const costOf = new Map(out.map((l, i) => [l.lineNo, stock[i].totalCost]));
  for (const [lineNo, cost] of costOf)
    await tx.documentLine.update({ where: { id: lineOf.get(lineNo)! }, data: { cost } });

  await tx.returnOffset.createMany({
    data: r.offsets.map((o) => ({ returnDocumentId: doc.id, targetDocumentId: o.documentId, amount: o.amount })),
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
        cashAccountId: refund.cashAccountId ?? null,
        supplierId: r.supplierId,
        branchId: branch.id,
        userId,
        allocations: { create: { documentId: doc.id, amount: given } },
      },
    });
  }

  const acc = await itemAccounts(
    tx,
    branch.id,
    lines.map((l) => l.itemId),
  );
  const account = async (key: "RB_KREDIT" | "RB_TUNAI" | "RB_PAJAK" | "RB_BIAYA") =>
    (await mappedAccounts(tx, branch.id, [key]))[key];
  const chosen = r.accounts ?? NO_ACCOUNTS;
  const journal: JournalLineInput[] = [];
  if (offset.gt(0)) journal.push({ accountId: await account("RB_KREDIT"), debit: offset });
  if (refund) journal.push({ accountId: await moneyAccount(tx, refund, () => account("RB_TUNAI")), debit: given });
  if (r.tax.gt(0)) journal.push({ accountId: chosen.taxAccountId ?? (await account("RB_PAJAK")), credit: r.tax });
  const otherCost = r.otherCost ?? zero;
  if (otherCost.gt(0)) {
    // ditambah ke total: supplier mengganti biayanya; dibayar terpisah: biaya kita sendiri, keluar dari kas pilihan
    const costAccount = chosen.otherCostAccountId ?? (await account("RB_BIAYA"));
    if (chosen.otherCostSeparate) {
      journal.push({ accountId: costAccount, debit: otherCost });
      journal.push({ accountId: chosen.otherCostFromId!, credit: otherCost });
    } else journal.push({ accountId: costAccount, credit: otherCost });
  }
  for (const l of lines) {
    const a = acc.get(l.itemId)!;
    const cost = costOf.get(l.lineNo) ?? zero;
    const diff = l.goods.sub(cost); // biaya lain yang tidak kembali, atau barang diambil dari lapisan berbiaya lain
    journal.push({ accountId: a.inventory, credit: cost });
    journal.push(diff.isNegative() ? { accountId: a.cogs, debit: diff.neg() } : { accountId: a.cogs, credit: diff });
  }
  await postJournal(tx, {
    branch,
    date,
    refType: REF,
    refNo: number,
    note: r.source ? `Retur ${number} dari faktur ${r.source.number}` : `Retur ${number} tanpa faktur`,
    lines: journal,
  });
  return { id: doc.id, number, total: r.total, offset, refund: back };
}

/** Batalkan retur: barang kembali ke lapisan asalnya, hutang muncul lagi, dan uang supplier dikembalikan. */
export async function voidReturn(tx: Tx, ctx: PurchaseCtx, id: number, reason: string): Promise<void> {
  const { branch, userId } = ctx;
  await lockDocument(tx, id);
  const doc = await tx.document.findFirst({
    where: { id, branchId: branch.id, type: "PURCHASE_RETURN" },
    include: { allocations: { include: { payment: true } }, offsetsAsReturn: { select: { targetDocumentId: true } } },
  });
  if (!doc) throw new PurchaseError("Retur tidak ditemukan.");
  if (doc.status !== "POSTED") throw new PurchaseError("Retur ini sudah dibatalkan.");
  await assertVoidable(tx, branch, doc.date);
  await lockInvoices(tx, [
    ...(doc.sourceId === null ? [] : [doc.sourceId]),
    ...doc.offsetsAsReturn.map((o) => o.targetDocumentId),
  ]);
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
        cashAccountId: x.cashAccountId,
        supplierId: x.supplierId,
        branchId: branch.id,
        userId,
        allocations: { create: { documentId: id, amount: x.amount } },
      },
    });
  }
  await reverseJournal(tx, { branch, date, refType: REF, refNo: doc.number, note: `Batal ${doc.number}: ${reason}` });
}
