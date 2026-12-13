import { Prisma } from "../../generated/prisma/client";
import { serialsMove } from "./serial";
import { openDocument, StockError, stockIn, stockOut, type DocInput, type StockOutLine } from "./stock";
import { postAdjustmentJournal } from "./stock-journal";

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;
type Tx = Prisma.TransactionClient;

export type TransferLine = {
  itemId: number;
  fromWarehouseId: number;
  toWarehouseId: number;
  qty: Dec | string; // satuan dasar, > 0
  docLineId?: number;
  stockLineId?: number;
  serials?: string[];
  preferLayer?: StockOutLine["preferLayer"]; // penerimaan: ambil lapisan kiriman ini, bukan kiriman lain yang juga sedang di jalan
};
export type TransferDone = {
  itemId: number;
  fromWarehouseId: number;
  toWarehouseId: number;
  qty: Dec;
  totalCost: Dec; // nilai yang keluar dari gudang asal (FIFO)
  valueIn: Dec; // nilai yang masuk ke gudang tujuan; bisa beda beberapa sen karena tiap lapisan dibulatkan sendiri
  shortageQty: Dec; // bagian yang tidak punya lapisan di gudang asal (memakai Item.costPrice)
};

/**
 * Transfer antar gudang dalam satu cabang, atau dari gudang transit cabang pengirim (otherBranchId) ke gudang cabang ini. Barang keluar dari gudang asal dengan FIFO, lalu masuk ke gudang tujuan
 * sebagai lapisan yang membawa BIAYA dan TANGGAL lapisan asalnya (urutan FIFO di tujuan mengikuti tanggal asal).
 * Tidak ada jurnal: akun persediaan melekat pada item, bukan gudang. Aman dipanggil ulang.
 * Bila barang yang tiba menutup stok minus di gudang tujuan, selisih biayanya dijurnalkan (lihat stock-journal).
 */
export async function postStockTransfer(
  tx: Tx,
  input: DocInput & { lines: TransferLine[]; otherBranchId?: number },
): Promise<{ alreadyPosted: boolean; done: TransferDone[]; totalAdjustment: Dec }> {
  const zero = new D(0);
  for (const l of input.lines) {
    if (!new D(l.qty).gt(0)) throw new StockError("Jumlah transfer harus lebih dari nol.");
    if (l.fromWarehouseId === l.toWarehouseId) throw new StockError("Gudang asal dan tujuan tidak boleh sama.");
  }
  const pairs = input.lines.flatMap((l) => [
    { itemId: l.itemId, warehouseId: l.fromWarehouseId },
    { itemId: l.itemId, warehouseId: l.toWarehouseId },
  ]);
  if (!(await openDocument(tx, input, pairs, input.otherBranchId)))
    return { alreadyPosted: true, done: [], totalAdjustment: zero };

  await serialsMove(
    tx,
    input,
    input.lines.map((l) => ({ ...l, warehouseId: l.fromWarehouseId })),
  );
  const done: TransferDone[] = [];
  const adjustments: { itemId: number; amount: Dec }[] = [];
  for (const l of input.lines) {
    const out = await stockOut(tx, input, {
      itemId: l.itemId,
      warehouseId: l.fromWarehouseId,
      qty: l.qty,
      docLineId: l.docLineId,
      stockLineId: l.stockLineId,
      preferLayer: l.preferLayer,
    });
    const usages = await tx.stockLayerUsage.findMany({ where: { movementId: out.movementId }, orderBy: { id: "asc" } });
    const layerIds = usages.map((u) => u.layerId).filter((x): x is number => x !== null);
    const layers = await tx.stockLayer.findMany({ where: { id: { in: layerIds } }, select: { id: true, date: true } });
    const layerDate = new Map(layers.map((x) => [x.id, x.date]));

    let adj = zero;
    let valueIn = zero;
    for (const u of usages) {
      const r = await stockIn(tx, input, {
        itemId: l.itemId,
        warehouseId: l.toWarehouseId,
        qty: u.qty,
        unitCost: u.unitCost,
        layerDate: u.layerId !== null ? layerDate.get(u.layerId)! : input.date,
        docLineId: l.docLineId,
        stockLineId: l.stockLineId,
      });
      adj = adj.add(r.adjustment);
      valueIn = valueIn.add(r.value);
    }
    adjustments.push({ itemId: l.itemId, amount: adj });
    done.push({
      itemId: l.itemId,
      fromWarehouseId: l.fromWarehouseId,
      toWarehouseId: l.toWarehouseId,
      qty: out.qty,
      totalCost: out.totalCost,
      valueIn,
      shortageQty: out.shortageQty,
    });
  }
  await postAdjustmentJournal(tx, {
    branch: input.branch,
    date: input.date,
    refType: input.refType,
    refNo: input.refNo,
    adjustments,
  });
  return { alreadyPosted: false, done, totalAdjustment: adjustments.reduce((s, a) => s.add(a.amount), zero) };
}
