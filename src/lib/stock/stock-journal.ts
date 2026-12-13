import type { Prisma } from "../../generated/prisma/client";
import {
  mappedAccounts,
  postJournal,
  type BranchRef,
  type JournalLineInput,
  type PostJournalResult,
} from "../accounting/journal";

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
 */
export async function postAdjustmentJournal(
  tx: Tx,
  input: {
    branch: BranchRef;
    date: Date;
    refType: string;
    refNo: string;
    adjustments: { itemId: number; amount: Dec }[];
  },
): Promise<PostJournalResult> {
  const nonZero = input.adjustments.filter((a) => !a.amount.isZero());
  if (nonZero.length === 0) return { journal: null, created: false };

  const acc = await itemAccounts(
    tx,
    input.branch.id,
    nonZero.map((a) => a.itemId),
  );
  const lines: JournalLineInput[] = [];
  for (const a of nonZero) {
    const ac = acc.get(a.itemId)!;
    const abs = a.amount.abs();
    if (a.amount.isPositive()) lines.push({ accountId: ac.cogs, debit: abs }, { accountId: ac.inventory, credit: abs });
    else lines.push({ accountId: ac.inventory, debit: abs }, { accountId: ac.cogs, credit: abs });
  }
  return postJournal(tx, {
    branch: input.branch,
    date: input.date,
    refType: `${input.refType}_SELISIH`,
    refNo: input.refNo,
    note: "Penyesuaian HPP penutupan stok minus",
    lines,
  });
}
