// Hapus Saldo Awal seperti tombol di layar Saldo Awal iPOS (pemilik 2026-12-22: "sesuaikan saja dengan ipos").
// Saldo awal terposting tidak dihapus dari database: dibatalkan dengan jurnal pembalik seperti dokumen lain, draf dihapus.
import { Prisma } from "../../generated/prisma/client";
import { assertVoidable, mappedAccounts, postJournal, reverseJournal } from "../accounting/journal";
import { advisoryLock } from "../core/lock";
import { lockStock, postStockIn, StockError, type StockInLine } from "./stock";
import type { StockCtx } from "./stock-doc";
import { itemAccounts } from "./stock-journal";
import { voidStock } from "./stock-return";

const D = Prisma.Decimal;
type Tx = Prisma.TransactionClient;

/** Posting saldo awal item: lapisan FIFO pertama di gudangnya, jurnal Dr Persediaan, Kr SA_HPP. */
export async function postOpening(tx: Tx, ctx: StockCtx, id: number): Promise<void> {
  await advisoryLock(tx, `stockdoc:${id}`);
  const doc = await tx.stockDocument.findFirst({
    where: { id, type: "OPENING", branchId: ctx.branch.id },
    include: { lines: { include: { item: true }, orderBy: { id: "asc" } } },
  });
  if (!doc) throw new StockError("Dokumen tidak ditemukan.");
  if (doc.status !== "DRAFT") throw new StockError("Dokumen ini sudah diposting atau dibatalkan.");
  if (!doc.toWarehouseId) throw new StockError("Gudang belum diisi.");
  if (doc.lines.length === 0) throw new StockError("Dokumen belum punya baris.");
  const warehouseId = doc.toWarehouseId;
  const lines: StockInLine[] = doc.lines.map((l) => {
    const baseQty = l.qty.mul(l.conversion);
    if (!baseQty.eq(baseQty.toDecimalPlaces(4)))
      throw new StockError(`Item ${l.item.code}: jumlah dalam satuan dasar harus maksimal 4 desimal.`);
    return {
      itemId: l.itemId,
      warehouseId,
      qty: baseQty,
      unitCost: l.cost.div(l.conversion).toDecimalPlaces(6, D.ROUND_HALF_UP),
      stockLineId: l.id,
      serials: l.serialNos,
    };
  });
  const r = await postStockIn(tx, { branch: ctx.branch, refType: "OPENING", refNo: doc.number, date: doc.date, lines });
  if (!r.alreadyPosted) {
    const acc = await itemAccounts(
      tx,
      ctx.branch.id,
      lines.map((l) => l.itemId),
    );
    const { SA_HPP } = await mappedAccounts(tx, ctx.branch.id, ["SA_HPP"] as const);
    await postJournal(tx, {
      branch: ctx.branch,
      date: doc.date,
      refType: "OPENING",
      refNo: doc.number,
      note: `Saldo awal item ${doc.number}`,
      lines: [
        ...r.done.map((d) => ({ accountId: acc.get(d.itemId)!.inventory, debit: d.value })),
        { accountId: SA_HPP, credit: r.totalValue },
      ],
    });
  }
  await tx.stockDocument.update({ where: { id }, data: { status: "POSTED" } });
}

/**
 * Hapus semua saldo awal item cabang ini sekaligus: draf dihapus, yang terposting dibatalkan. Semuanya atau tidak sama
 * sekali: bila satu saldo awal tidak bisa dibatalkan (barangnya sudah terpakai, periodenya ditutup), tidak ada yang berubah.
 */
export async function clearOpening(
  tx: Tx,
  ctx: StockCtx,
  reason: string,
): Promise<{ voided: number; deleted: number }> {
  await advisoryLock(tx, `saldo-awal-item:${ctx.branch.id}`);
  const docs = await tx.stockDocument.findMany({
    where: { type: "OPENING", branchId: ctx.branch.id, status: { not: "VOID" } },
    include: { lines: { select: { itemId: true } } },
    orderBy: { id: "asc" },
  });
  if (docs.length === 0) throw new StockError("Tidak ada saldo awal item yang bisa dihapus.");
  for (const d of docs) await advisoryLock(tx, `stockdoc:${d.id}`);
  const posted = docs.filter((d) => d.status === "POSTED");
  await lockStock(
    tx,
    posted.flatMap((d) => d.lines.map((l) => ({ itemId: l.itemId, warehouseId: d.toWarehouseId! }))),
  );
  const now = new Date(); // setelah kunci, lihat settleStockDraft
  for (const d of posted) {
    await assertVoidable(tx, ctx.branch, d.date);
    try {
      await voidStock(tx, { branch: ctx.branch, refType: "OPENING", refNo: d.number, date: now });
    } catch (e) {
      if (e instanceof StockError) throw new StockError(`Saldo awal ${d.number}: ${e.message}`);
      throw e;
    }
    await reverseJournal(tx, { branch: ctx.branch, date: now, refType: "OPENING", refNo: d.number });
    await tx.stockDocument.update({
      where: { id: d.id },
      data: { status: "VOID", voidedAt: now, voidedById: ctx.userId, voidReason: reason },
    });
  }
  const drafts = docs.filter((d) => d.status === "DRAFT").map((d) => d.id);
  await tx.stockDocumentLine.deleteMany({ where: { stockDocumentId: { in: drafts } } });
  await tx.stockDocument.deleteMany({ where: { id: { in: drafts } } });
  return { voided: posted.length, deleted: drafts.length };
}
