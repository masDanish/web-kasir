// Bagian yang sama antara nota kasir dan faktur penjualan: barang keluar (termasuk isi rakitan), akun penerima uang, dan jurnal penjualan.
import { Prisma, type PayMethod } from "../generated/prisma/client";
import { explodeAssembly, type Parts } from "./assembly";
import { mappedAccounts, type BranchRef, type JournalLineInput } from "./journal";
import { PosError, type PricedCart } from "./pos-pricing";
import { allocate } from "./pricing";
import { postStockOut } from "./stock";
import { itemAccounts } from "./stock-journal";

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;
type Tx = Prisma.TransactionClient;

export type Leaf = { line: number; itemId: number; qty: Dec; stocked: boolean };

/** Susunan rakitan yang dibutuhkan, dimuat bertingkat. */
async function loadParts(tx: Tx, rootIds: number[]): Promise<Parts> {
  const parts: Parts = new Map();
  let next = [...new Set(rootIds)];
  while (next.length > 0) {
    const rows = await tx.assemblyPart.findMany({ where: { assemblyId: { in: next } }, orderBy: { componentId: "asc" } });
    for (const id of next) parts.set(id, rows.filter((r) => r.assemblyId === id).map((r) => ({ componentId: r.componentId, qty: r.qty.toString() })));
    next = [...new Set(rows.map((r) => r.componentId))].filter((id) => !parts.has(id));
  }
  return parts;
}

/** Barang yang benar-benar keluar untuk tiap baris (rakitan diurai menjadi komponennya). */
export async function stockNeeds(tx: Tx, cart: Pick<PricedCart, "lines">): Promise<Leaf[]> {
  const parts = await loadParts(tx, cart.lines.filter((l) => l.type === "ASSEMBLY").map((l) => l.itemId));
  const raw = cart.lines.flatMap((l, line): { line: number; itemId: number; qty: Dec }[] => {
    if (l.type !== "ASSEMBLY") return [{ line, itemId: l.itemId, qty: l.baseQty }];
    if ((parts.get(l.itemId) ?? []).length === 0) throw new PosError(`Rakitan ${l.code} belum punya komponen.`);
    return [...explodeAssembly(parts, l.itemId, l.baseQty.toString())].map(([itemId, qty]) => ({ line, itemId, qty }));
  });
  const items = await tx.item.findMany({
    where: { id: { in: [...new Set(raw.map((r) => r.itemId))] } },
    select: { id: true, code: true, type: true, useSerial: true },
  });
  const byId = new Map(items.map((i) => [i.id, i]));
  return raw.map((r) => {
    const item = byId.get(r.itemId)!;
    if (item.type === "ASSEMBLY") throw new PosError(`Rakitan ${item.code} belum punya komponen.`);
    if (item.useSerial) throw new PosError(`Item ${item.code} memakai nomor seri, belum bisa dijual.`);
    return { ...r, qty: r.qty.toDecimalPlaces(4, D.ROUND_HALF_UP), stocked: item.type === "GOODS" };
  });
}

/** Awalan kunci Setting Perkiraan: KSR = kasir, JUAL = penjualan back office. */
export type SaleSide = "KSR" | "JUAL";

/** Akun penerima uang untuk tiap pembayaran. */
export async function paymentAccounts(tx: Tx, branchId: number, side: SaleSide, payments: { method: PayMethod; bankId: number | null; eMoneyId?: number | null }[]): Promise<number[]> {
  const banks = await tx.bank.findMany({ where: { id: { in: payments.flatMap((p) => p.bankId ?? []) } } });
  const wallets = await tx.eMoneyProduct.findMany({ where: { id: { in: payments.flatMap((p) => p.eMoneyId ?? []) } } });
  const account = async (name: "TUNAI" | "KK" | "DEBIT") => (await mappedAccounts(tx, branchId, [`${side}_${name}`]))[`${side}_${name}`];
  const out: number[] = [];
  for (const p of payments) {
    if (p.method === "CASH") {
      out.push(await account("TUNAI"));
    } else if (p.method === "EMONEY") {
      const w = wallets.find((x) => x.id === p.eMoneyId);
      if (!w || !w.active) throw new PosError("Produk e-money tidak ditemukan atau nonaktif.");
      if (w.accountId === null) throw new PosError(`E-Money ${w.name} belum punya akun.`);
      out.push(w.accountId);
    } else {
      const b = banks.find((x) => x.id === p.bankId);
      if (!b || !b.active) throw new PosError("Bank tidak ditemukan atau nonaktif.");
      // kartu kredit memakai akun kartu kredit bank; debit, transfer, dan QRIS memakai akun kartu debit
      const credit = p.method === "CREDIT_CARD";
      out.push((credit ? b.creditAccountId : b.debitAccountId) ?? (await account(credit ? "KK" : "DEBIT")));
    }
  }
  return out;
}

const REVENUE = {
  GOODS: ["revenueAccountId", "ITEM_JUAL"],
  ASSEMBLY: ["revenueAccountId", "ITEM_JUAL"],
  SERVICE: ["serviceAccountId", "ITEM_JASA"],
  NON_INVENTORY: ["nonInventoryAccountId", "ITEM_NONINVENTORY"],
} as const;

export type Issued = {
  leaves: Leaf[];
  costOf: Map<Leaf, Dec>; // biaya FIFO tiap barang yang keluar
  shortages: { code: string; qty: Dec }[]; // bagian yang dijual saat stok kurang
};

/** Keluarkan barang lewat FIFO dan catat HPP serta isi rakitan di tiap baris. Pemanggil sudah memegang lockStock. lineIds searah dengan cart.lines. */
export async function issueGoods(
  tx: Tx,
  ref: { branch: BranchRef; refType: string; refNo: string; date: Date; warehouseId: number },
  cart: Pick<PricedCart, "lines">,
  leaves: Leaf[],
  lineIds: number[],
): Promise<Issued> {
  const { warehouseId, ...doc } = ref;
  const out = leaves.filter((l) => l.stocked);
  const done = out.length === 0 ? [] : (await postStockOut(tx, {
    ...doc, lines: out.map((l) => ({ itemId: l.itemId, warehouseId, qty: l.qty, docLineId: lineIds[l.line] })),
  })).done;
  const costOf = new Map(out.map((l, i) => [l, done[i].totalCost]));
  for (const [i, id] of lineIds.entries()) {
    const cost = leaves.filter((l) => l.line === i).reduce((s, l) => s.add(costOf.get(l) ?? 0), new D(0));
    if (!cost.isZero()) await tx.documentLine.update({ where: { id }, data: { cost } });
  }
  const components = leaves.filter((l) => cart.lines[l.line].type === "ASSEMBLY");
  if (components.length > 0) {
    await tx.documentLineComponent.createMany({
      data: components.map((l) => ({ documentLineId: lineIds[l.line], componentId: l.itemId, qty: l.qty, cost: costOf.get(l) ?? new D(0) })),
    });
  }
  const short = done.filter((d) => d.shortageQty.gt(0));
  const codes = await tx.item.findMany({ where: { id: { in: short.map((d) => d.itemId) } }, select: { id: true, code: true } });
  return { leaves, costOf, shortages: short.map((d) => ({ code: codes.find((c) => c.id === d.itemId)!.code, qty: d.shortageQty })) };
}

/** Baris jurnal penjualan selain uang dan piutang: potongan, pajak, pendapatan tiap baris, serta HPP dan persediaan. */
export async function saleJournalLines(tx: Tx, branchId: number, side: SaleSide, cart: PricedCart, goods: Issued): Promise<JournalLineInput[]> {
  const items = await tx.item.findMany({ where: { id: { in: cart.lines.map((l) => l.itemId) } } });
  const itemOf = new Map(items.map((i) => [i.id, i]));
  const revenue = cart.lines.map((l) => {
    const [field, key] = REVENUE[l.type];
    return { accountId: itemOf.get(l.itemId)![field], key };
  });
  const [discountKey, taxKey] = [`${side}_POT`, `${side}_PAJAK`];
  const keys = new Set<string>(revenue.filter((r, i) => r.accountId === null && !cart.lines[i].net.isZero()).map((r) => r.key));
  if (!cart.discountAmount.isZero()) keys.add(discountKey);
  if (!cart.tax.isZero()) keys.add(taxKey);
  // HPP rakitan memakai akun HPP milik rakitan, bukan milik komponennya
  if (goods.leaves.some((l) => l.stocked && cart.lines[l.line].type === "ASSEMBLY" && itemOf.get(cart.lines[l.line].itemId)!.cogsAccountId === null)) keys.add("ITEM_HPP");
  const map = await mappedAccounts(tx, branchId, [...keys]);

  const journal: JournalLineInput[] = [];
  if (!cart.discountAmount.isZero()) journal.push({ accountId: map[discountKey], debit: cart.discountAmount });
  if (!cart.tax.isZero()) journal.push({ accountId: map[taxKey], credit: cart.tax });
  // pajak termasuk harga: dikeluarkan dari pendapatan tiap baris secara proporsional
  const inside = allocate(cart.taxMode === "INCLUDE" ? cart.tax : new D(0), cart.lines.map((l) => l.net));
  cart.lines.forEach((l, i) => {
    if (!l.net.isZero()) journal.push({ accountId: revenue[i].accountId ?? map[revenue[i].key], credit: l.net.sub(inside[i]) });
  });
  const out = goods.leaves.filter((l) => l.stocked);
  if (out.length > 0) {
    const acc = await itemAccounts(tx, branchId, out.map((l) => l.itemId));
    for (const l of out) {
      const cost = goods.costOf.get(l)!;
      if (cost.isZero()) continue;
      const parent = cart.lines[l.line];
      const cogs = parent.type === "ASSEMBLY" ? (itemOf.get(parent.itemId)!.cogsAccountId ?? map.ITEM_HPP) : acc.get(l.itemId)!.cogs;
      journal.push({ accountId: cogs, debit: cost }, { accountId: acc.get(l.itemId)!.inventory, credit: cost });
    }
  }
  return journal;
}
