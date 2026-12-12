import type { Prisma } from "@/generated/prisma/client";
import { posItems } from "@/lib/pos-catalog";
import { editable } from "../pembelian/input";
import type { SalesEditorLine } from "./editor";

type Line = Prisma.DocumentLineGetPayload<object>;

/** Baris draf tersimpan menjadi isian formulir. Harga dan diskon otomatis tetap kosong supaya terus mengikuti master. */
export async function salesEditorLines(warehouseId: number, lines: Line[]): Promise<SalesEditorLine[]> {
  const ids = [...new Set(lines.map((l) => l.itemId))];
  const items = new Map((await posItems(ids.map((id) => ({ id, scanned: null, exact: false })), warehouseId)).map((i) => [i.itemId, i]));
  return lines.map((l) => {
    const { code, name, units, imageVersion } = items.get(l.itemId)!;
    return {
      itemId: l.itemId, code, name, units, imageVersion, itemUnitId: l.itemUnitId, qty: l.qty.toString().replace(".", ","),
      price: l.priceManual ? editable(l.price.toFixed(2)) : "", discount: l.discount ?? "",
    };
  });
}
