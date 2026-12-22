// Bagian yang sama antara nota kasir dan faktur penjualan: barang keluar (termasuk isi rakitan), akun penerima uang, dan jurnal penjualan.
import { Prisma, type PayMethod } from "../../generated/prisma/client";
import { explodeAssembly, type Parts } from "../catalog/assembly";
import { mappedAccounts, type BranchRef, type JournalLineInput } from "../accounting/journal";
import { PosError, type PricedCart } from "../pos/pos-pricing";
import { allocate } from "../catalog/pricing";
import { generalOf } from "../core/app-settings";
import { postStockOut } from "../stock/stock";
import { itemAccounts } from "../stock/stock-journal";
import { checkAccount } from "../purchase/purchase";

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;
type Tx = Prisma.TransactionClient;

export type Leaf = { line: number; itemId: number; qty: Dec; stocked: boolean; serials?: string[] };

/** Susunan rakitan yang dibutuhkan, dimuat bertingkat. */
async function loadParts(tx: Tx, rootIds: number[]): Promise<Parts> {
  const parts: Parts = new Map();
  let next = [...new Set(rootIds)];
  while (next.length > 0) {
    const rows = await tx.assemblyPart.findMany({
      where: { assemblyId: { in: next } },
      orderBy: { componentId: "asc" },
    });
    for (const id of next)
      parts.set(
        id,
        rows.filter((r) => r.assemblyId === id).map((r) => ({ componentId: r.componentId, qty: r.qty.toString() })),
      );
    next = [...new Set(rows.map((r) => r.componentId))].filter((id) => !parts.has(id));
  }
  return parts;
}

/** Barang yang benar-benar keluar untuk tiap baris (rakitan diurai menjadi komponennya). */
export async function stockNeeds(tx: Tx, cart: Pick<PricedCart, "lines">): Promise<Leaf[]> {
  const parts = await loadParts(
    tx,
    cart.lines.filter((l) => l.type === "ASSEMBLY").map((l) => l.itemId),
  );
  const raw = cart.lines.flatMap((l, line): { line: number; itemId: number; qty: Dec; serials?: string[] }[] => {
    if (l.type !== "ASSEMBLY") return [{ line, itemId: l.itemId, qty: l.baseQty, serials: l.serials }];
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
    if (item.useSerial && !r.serials)
      throw new PosError(`Komponen ${item.code} memakai nomor seri, rakitannya belum bisa dijual.`);
    return { ...r, qty: r.qty.toDecimalPlaces(4, D.ROUND_HALF_UP), stocked: item.type === "GOODS" };
  });
}

/** Awalan kunci Setting Perkiraan: KSR = kasir, JUAL = penjualan back office. */
export type SaleSide = "KSR" | "JUAL";

/** Akun penerima uang untuk tiap pembayaran. */
export async function paymentAccounts(
  tx: Tx,
  branchId: number,
  side: SaleSide,
  payments: { method: PayMethod; bankId: number | null; eMoneyId?: number | null; cashAccountId?: number | null }[],
): Promise<number[]> {
  const banks = await tx.bank.findMany({ where: { id: { in: payments.flatMap((p) => p.bankId ?? []) } } });
  const wallets = await tx.eMoneyProduct.findMany({ where: { id: { in: payments.flatMap((p) => p.eMoneyId ?? []) } } });
  const account = async (name: "TUNAI" | "KK" | "DEBIT" | "POT") =>
    (await mappedAccounts(tx, branchId, [`${side}_${name}`]))[`${side}_${name}`];
  const out: number[] = [];
  for (const p of payments) {
    if (p.method === "CASH") {
      // tunai ke akun kas pilihan ("Kode Akun" di iPOS); kosong = Setting Perkiraan
      out.push(p.cashAccountId ? await checkAccount(tx, p.cashAccountId, "cash", branchId) : await account("TUNAI"));
    } else if (p.method === "POINT") {
      out.push(await account("POT")); // poin adalah potongan, bukan uang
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
  const done =
    out.length === 0
      ? []
      : (
          await postStockOut(tx, {
            ...doc,
            lines: out.map((l) => ({
              itemId: l.itemId,
              warehouseId,
              qty: l.qty,
              docLineId: lineIds[l.line],
              serials: l.serials,
            })),
          })
        ).done;
  const costOf = new Map(out.map((l, i) => [l, done[i].totalCost]));
  for (const [i, id] of lineIds.entries()) {
    const cost = leaves.filter((l) => l.line === i).reduce((s, l) => s.add(costOf.get(l) ?? 0), new D(0));
    if (!cost.isZero()) await tx.documentLine.update({ where: { id }, data: { cost } });
  }
  const components = leaves.filter((l) => cart.lines[l.line].type === "ASSEMBLY");
  if (components.length > 0) {
    await tx.documentLineComponent.createMany({
      data: components.map((l) => ({
        documentLineId: lineIds[l.line],
        componentId: l.itemId,
        qty: l.qty,
        cost: costOf.get(l) ?? new D(0),
      })),
    });
  }
  const short = done.filter((d) => d.shortageQty.gt(0));
  const codes = await tx.item.findMany({
    where: { id: { in: short.map((d) => d.itemId) } },
    select: { id: true, code: true },
  });
  if (short.length > 0 && (await generalOf(tx)).stockCheck === "BLOCK")
    throw new PosError(
      `Stok tidak cukup: ${codes.map((c) => c.code).join(", ")}. Penjualan ditolak oleh Pengaturan Umum.`,
    );
  return {
    leaves,
    costOf,
    shortages: short.map((d) => ({ code: codes.find((c) => c.id === d.itemId)!.code, qty: d.shortageQty })),
  };
}

type SoldItem = { itemId: number; type: PricedCart["lines"][number]["type"] };

/** Akun pendapatan tiap baris. used = false untuk baris bernilai nol, supaya akun yang tidak dipakai tidak wajib diatur (hasilnya 0). */
export async function revenueAccounts(
  tx: Tx,
  branchId: number,
  lines: (SoldItem & { used: boolean })[],
): Promise<number[]> {
  const items = new Map(
    (await tx.item.findMany({ where: { id: { in: lines.map((l) => l.itemId) } } })).map((i) => [i.id, i]),
  );
  const found = lines.map((l) => {
    const [field, key] = REVENUE[l.type];
    return { id: items.get(l.itemId)![field], key, used: l.used };
  });
  const map: Record<string, number> = await mappedAccounts(tx, branchId, [
    ...new Set(found.filter((f) => f.used && f.id === null).map((f) => f.key)),
  ]);
  return found.map((f) => (f.used ? (f.id ?? map[f.key]) : 0));
}

/** Akun HPP dan persediaan tiap barang. HPP rakitan memakai akun HPP milik rakitan, bukan milik komponennya. */
export async function goodsAccounts(
  tx: Tx,
  branchId: number,
  lines: SoldItem[],
  leaves: Leaf[],
): Promise<Map<Leaf, { cogs: number; inventory: number }>> {
  if (leaves.length === 0) return new Map();
  const own = await itemAccounts(
    tx,
    branchId,
    leaves.map((l) => l.itemId),
  );
  const parentIds = [
    ...new Set(
      leaves
        .map((l) => lines[l.line])
        .filter((p) => p.type === "ASSEMBLY")
        .map((p) => p.itemId),
    ),
  ];
  const parents = new Map(
    (await tx.item.findMany({ where: { id: { in: parentIds } }, select: { id: true, cogsAccountId: true } })).map(
      (p) => [p.id, p.cogsAccountId],
    ),
  );
  const fallback = [...parents.values()].includes(null)
    ? (await mappedAccounts(tx, branchId, ["ITEM_HPP"])).ITEM_HPP
    : 0;
  return new Map(
    leaves.map((l) => {
      const { cogs, inventory } = own.get(l.itemId)!;
      const parent = lines[l.line];
      return [l, { inventory, cogs: parent.type === "ASSEMBLY" ? (parents.get(parent.itemId) ?? fallback) : cogs }];
    }),
  );
}

/** Baris jurnal penjualan selain uang dan piutang: potongan, pajak, pendapatan tiap baris, serta HPP dan persediaan. */
export async function saleJournalLines(
  tx: Tx,
  branchId: number,
  side: SaleSide,
  cart: PricedCart,
  goods: Issued,
  chosen: { discountAccountId?: number | null; taxAccountId?: number | null } = {}, // akun pilihan faktur; kosong = Setting Perkiraan
): Promise<JournalLineInput[]> {
  const [discountKey, taxKey, roundKey] = [`${side}_POT`, `${side}_PAJAK`, `${side}_BULAT`];
  const map = await mappedAccounts(tx, branchId, [
    ...(cart.discountAmount.isZero() || chosen.discountAccountId ? [] : [discountKey]),
    ...(cart.tax.isZero() || chosen.taxAccountId ? [] : [taxKey]),
    ...(cart.rounding.isZero() ? [] : [roundKey]),
  ]);
  const journal: JournalLineInput[] = [];
  if (!cart.discountAmount.isZero())
    journal.push({ accountId: chosen.discountAccountId ?? map[discountKey], debit: cart.discountAmount });
  if (!cart.tax.isZero()) journal.push({ accountId: chosen.taxAccountId ?? map[taxKey], credit: cart.tax });
  if (!cart.rounding.isZero()) journal.push({ accountId: map[roundKey], credit: cart.rounding });
  // pajak termasuk harga: dikeluarkan dari pendapatan tiap baris secara proporsional
  const inside = allocate(
    cart.taxMode === "INCLUDE" ? cart.tax : new D(0),
    cart.lines.map((l) => l.net),
  );
  const revenue = await revenueAccounts(
    tx,
    branchId,
    cart.lines.map((l) => ({ itemId: l.itemId, type: l.type, used: !l.net.isZero() })),
  );
  cart.lines.forEach((l, i) => {
    if (!l.net.isZero()) journal.push({ accountId: revenue[i], credit: l.net.sub(inside[i]) });
  });
  const accounts = await goodsAccounts(
    tx,
    branchId,
    cart.lines,
    goods.leaves.filter((l) => l.stocked && !goods.costOf.get(l)!.isZero()),
  );
  for (const [l, a] of accounts)
    journal.push(
      { accountId: a.cogs, debit: goods.costOf.get(l)! },
      { accountId: a.inventory, credit: goods.costOf.get(l)! },
    );
  return journal;
}
