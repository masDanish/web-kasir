import type { Prisma } from "../../generated/prisma/client";
import { mappedAccounts, postJournal, type BranchRef, type JournalLineInput } from "../accounting/journal";
import { localDate } from "../core/dates";

type Tx = Prisma.TransactionClient;
type Dec = Prisma.Decimal;

export type ItemAccounts = { inventory: number; cogs: number };

/** Akun persediaan dan HPP per item: akun milik item, atau bawaan Setting Perkiraan (ITEM_PERS, ITEM_HPP). */
export async function itemAccounts(tx: Tx, branchId: number, itemIds: number[]): Promise<Map<number, ItemAccounts>> {
  const items = await tx.item.findMany({
    where: { id: { in: [...new Set(itemIds)] } },
    select: { id: true, inventoryAccountId: true, cogsAccountId: true },
  });
  const needInv = items.some((i) => i.inventoryAccountId === null);
  const needCogs = items.some((i) => i.cogsAccountId === null);
  const keys = [...(needInv ? (["ITEM_PERS"] as const) : []), ...(needCogs ? (["ITEM_HPP"] as const) : [])];
  const def = keys.length > 0 ? await mappedAccounts(tx, branchId, keys) : ({} as Record<string, number>);
  return new Map(
    items.map((i) => [
      i.id,
      { inventory: i.inventoryAccountId ?? def["ITEM_PERS"], cogs: i.cogsAccountId ?? def["ITEM_HPP"] },
    ]),
  );
}

/**
 * Jurnal penyesuaian HPP (selisih biaya nyata dan biaya sementara).
 * amount > 0: HPP naik (Dr HPP, Kr Persediaan). amount < 0: sebaliknya.
 * refType jurnalnya "<refType>_SELISIH" dengan refNo dokumen yang sama.
 * Selisih bertanggal sendiri (transaksi lain yang dihitung ulang) dijurnal per bulan, supaya laba tiap bulan benar;
 * bulan kedua dan seterusnya memakai refNo "<refNo>#2", "#3", dan seterusnya.
 */
export async function postAdjustmentJournal(
  tx: Tx,
  input: {
    branch: BranchRef;
    date: Date;
    refType: string;
    refNo: string;
    adjustments: { itemId: number; amount: Dec; date?: Date }[];
  },
): Promise<void> {
  const nonZero = input.adjustments.filter((a) => !a.amount.isZero());
  if (nonZero.length === 0) return;

  const acc = await itemAccounts(
    tx,
    input.branch.id,
    nonZero.map((a) => a.itemId),
  );
  const months = new Map<string, { date: Date; dated: boolean; lines: JournalLineInput[] }>();
  for (const a of nonZero) {
    const date = a.date ?? input.date;
    const key = localDate(date, input.branch.timezone).slice(0, 7);
    const m = months.get(key) ?? { date, dated: false, lines: [] };
    months.set(key, m);
    if (date > m.date) m.date = date;
    if (a.date) m.dated = true;
    const ac = acc.get(a.itemId)!;
    const abs = a.amount.abs();
    if (a.amount.isPositive())
      m.lines.push({ accountId: ac.cogs, debit: abs }, { accountId: ac.inventory, credit: abs });
    else m.lines.push({ accountId: ac.inventory, debit: abs }, { accountId: ac.cogs, credit: abs });
  }
  for (const [i, key] of [...months.keys()].sort().entries()) {
    const m = months.get(key)!;
    await postJournal(tx, {
      branch: input.branch,
      date: m.date,
      refType: `${input.refType}_SELISIH`,
      refNo: i === 0 ? input.refNo : `${input.refNo}#${i + 1}`,
      note: m.dated ? "Penyesuaian HPP transaksi bertanggal mundur" : "Penyesuaian HPP penutupan stok minus",
      lines: m.lines,
    });
  }
}
