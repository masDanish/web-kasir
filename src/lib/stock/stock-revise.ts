// "Ubah" item masuk, item keluar, atau transfer yang sudah diposting (pemilik 2026-12-22: "sesuaikan saja dengan ipos").
// iPOS membuka dokumen tersimpan untuk diedit langsung. Dokumen terposting di sini tidak pernah diedit, jadi hasilnya dibuat
// sama lewat dua langkah: dokumen lama dibatalkan dengan jurnal pembalik, lalu draf baru bernomor baru berisi data yang
// sama dibuka untuk diubah dan diposting lagi. Caranya sama dengan penjualan (lib/sales/revise.ts) [perlu dicek di iPOS].
import { randomUUID } from "node:crypto";
import type { Prisma } from "../../generated/prisma/client";
import { localDate } from "../core/dates";
import { withoutLimits } from "../core/limit-scope";
import { StockError } from "./stock";
import { lockStockDoc, saveStockDraft, STOCK_DOC, voidStockDoc, type FormType, type StockCtx } from "./stock-doc";
import { voidTransfer } from "./stock-send";

type Tx = Prisma.TransactionClient;

/**
 * Batalkan dokumen terposting lalu buat draf penggantinya. Semua syarat pembatalan berlaku (barang masuk yang sudah
 * terpakai, transfer antar cabang yang sudah diterima, periode tertutup); gagal di mana pun berarti tidak ada yang berubah.
 */
export async function reviseStockDoc(
  tx: Tx,
  ctx: StockCtx,
  type: FormType,
  id: number,
  reason: string,
): Promise<{ id: number; number: string; old: string }> {
  const doc = await lockStockDoc(tx, ctx, type, id);
  if (doc.status !== "POSTED")
    throw new StockError(`Hanya ${STOCK_DOC[type].label.toLowerCase()} yang sudah diposting yang bisa diubah.`);
  const warehouseId = type === "ITEM_IN" ? doc.toWarehouseId : doc.fromWarehouseId;
  if (warehouseId === null) throw new StockError("Gudang dokumen ini tidak ditemukan.");
  const input = {
    warehouseId,
    toWarehouseId: type === "TRANSFER" ? doc.toWarehouseId : null,
    date: localDate(doc.date, ctx.branch.timezone),
    note: doc.note,
    counterAccountId: type === "TRANSFER" ? null : doc.counterAccountId,
    lines: doc.lines.map((l) => ({
      itemUnitId: l.itemUnitId,
      qty: l.qty.toString(),
      cost: type === "ITEM_IN" ? l.cost.toFixed(2) : "0",
      serials: l.serialNos,
    })),
  };
  const note = `Batal untuk diubah: ${reason}`;
  if (type === "TRANSFER") await voidTransfer(tx, ctx, id, note);
  else await voidStockDoc(tx, ctx, type, id, note);
  const draft = await withoutLimits(() => saveStockDraft(tx, ctx, type, { id: null, clientKey: randomUUID(), input }));
  return { id: draft.id, number: draft.number, old: doc.number };
}
