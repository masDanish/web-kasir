// Jurnal komisi sales, seperti iPOS 4.0.9.0: komisi menjadi beban dan langsung mengurangi kas saat barang dijual.
// Dicatat sebagai jurnal tersendiri (refType berakhiran _KOMISI), jadi nota lama yang komisinya belum pernah dijurnal
// bisa dikenali. Hitungan laci shift tidak ikut berkurang.
import { Prisma } from "../../generated/prisma/client";
import { mappedAccounts, postJournal, reverseJournal, type BranchRef } from "../accounting/journal";

type Tx = Prisma.TransactionClient;
type Dec = Prisma.Decimal;
type Ref = { branch: BranchRef; refType: string; refNo: string; date: Date };

export const commissionRef = (refType: string) => `${refType}_KOMISI`;

/** side = awalan kunci Setting Perkiraan. RJ (retur) membalik arahnya: kas bertambah, beban berkurang. */
export async function postCommission(tx: Tx, ref: Ref, side: "KSR" | "JUAL" | "RJ", commissions: Dec[]) {
  const total = commissions.reduce((s, v) => s.add(v), new Prisma.Decimal(0));
  if (!total.gt(0)) return;
  const [expense, cash] = [`${side}_KOMISI`, `${side}_TUNAI`];
  const map = await mappedAccounts(tx, ref.branch.id, [expense, cash]);
  const back = side === "RJ";
  await postJournal(tx, {
    ...ref,
    refType: commissionRef(ref.refType),
    note: `${back ? "Komisi berkurang" : "Komisi"} ${ref.refNo}`,
    lines: [
      { accountId: map[expense], ...(back ? { credit: total } : { debit: total }) },
      { accountId: map[cash], ...(back ? { debit: total } : { credit: total }) },
    ],
  });
}

/** Balik jurnal komisi dokumen yang dibatalkan; dokumen tanpa jurnal komisi dilewati. */
export const voidCommission = (tx: Tx, ref: Ref & { note: string }) =>
  reverseJournal(tx, { ...ref, refType: commissionRef(ref.refType), note: `Komisi: ${ref.note}` });

/** Apakah komisi penjualan ini pernah dijurnal. Bila tidak, returnya juga tidak menjurnal komisi. */
export const hasCommissionJournal = async (tx: Tx, refType: string, refNo: string) =>
  (await tx.journal.count({ where: { refType: commissionRef(refType), refNo } })) > 0;
