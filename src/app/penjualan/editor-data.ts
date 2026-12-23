import type { Prisma } from "@/generated/prisma/client";
import { posItems } from "@/lib/pos/pos-catalog";
import { editable } from "../pembelian/input";
import type { SalesEditorLine } from "./editor";

type Line = Prisma.DocumentLineGetPayload<object>;

/** Baris draf tersimpan menjadi isian formulir. Harga dan diskon otomatis tetap kosong supaya terus mengikuti master. */
export async function salesEditorLines(warehouseId: number, lines: Line[]): Promise<SalesEditorLine[]> {
  const ids = [...new Set(lines.map((l) => l.itemId))];
  const items = new Map(
    (
      await posItems(
        ids.map((id) => ({ id, scanned: null, exact: false })),
        warehouseId,
      )
    ).map((i) => [i.itemId, i]),
  );
  return lines.map((l) => {
    const { code, name, units, imageVersion, useSerial, extra } = items.get(l.itemId)!;
    return {
      itemId: l.itemId,
      code,
      name,
      extra,
      units,
      imageVersion,
      itemUnitId: l.itemUnitId,
      qty: l.qty.toString().replace(".", ","),
      price: l.priceManual ? editable(l.price.toFixed(2)) : "",
      // draf hanya menyimpan potongan Rp yang diketik; potongan promo dihitung lagi
      discount: l.discountPerUnit ? editable(l.discountPerUnit.toFixed(2)) : (l.discount ?? ""),
      discountRp: l.discountPerUnit !== null,
      sourceLineId: l.sourceLineId,
      useSerial,
      serials: l.serialNos,
    };
  });
}

/** Baris pesanan yang masih bersisa, harga dan diskonnya dikosongkan supaya mengikuti pesanan. draft = baris faktur draf yang sedang diubah. */
export async function shipLines(
  warehouseId: number,
  orderLines: Line[],
  draft: Line[] | null,
): Promise<SalesEditorLine[]> {
  const open = orderLines.filter((l) => l.qty.gt(l.fulfilledQty) || draft?.some((x) => x.sourceLineId === l.id));
  const saved = draft ? await salesEditorLines(warehouseId, draft) : [];
  return (await salesEditorLines(warehouseId, open)).map((line, i) => {
    const left = open[i].qty.sub(open[i].fulfilledQty);
    const mine = saved.find((x) => x.sourceLineId === open[i].id);
    return {
      ...line,
      sourceLineId: open[i].id,
      left: left.toString(),
      qty: draft ? (mine?.qty ?? "0") : left.toString().replace(".", ","),
      price: mine?.price ?? "",
      discount: mine?.discount ?? "",
      discountRp: mine?.discountRp ?? false,
      serials: mine?.serials ?? [],
    };
  });
}
