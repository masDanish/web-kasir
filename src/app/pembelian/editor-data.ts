import type { Prisma } from "@/generated/prisma/client";
import { readGeneral } from "@/lib/core/app-settings";
import { prisma } from "@/lib/core/prisma";
import { purchaseItems } from "@/lib/purchase/purchase-catalog";
import type { EditorDoc, EditorLine } from "./editor";
import { editable } from "./input";

type Line = Prisma.DocumentLineGetPayload<object>;
const qtyText = (q: Prisma.Decimal) => q.toString().replace(".", ",");

/** Baris dokumen tersimpan menjadi isian formulir. */
export async function editorLines(branchId: number, lines: Line[], hidePrice = false): Promise<EditorLine[]> {
  const items = new Map(
    (await purchaseItems(prisma, branchId, [...new Set(lines.map((l) => l.itemId))], hidePrice)).map((i) => [
      i.itemId,
      i,
    ]),
  );
  return lines.map((l) => {
    const { code, name, units, useSerial, extra } = items.get(l.itemId)!;
    return {
      itemId: l.itemId,
      code,
      name,
      extra,
      units,
      useSerial,
      serials: l.serialNos,
      itemUnitId: l.itemUnitId,
      qty: qtyText(l.qty),
      price: editable(l.price.toFixed(2)),
      ...lineDiscount(l),
      sourceLineId: l.sourceLineId,
    };
  });
}

/** Diskon baris tersimpan: persen, atau Rp per satuan. */
const lineDiscount = (l: Line) =>
  l.discountPerUnit
    ? { discount: editable(l.discountPerUnit.toFixed(2)), discountRp: true }
    : { discount: l.discount ?? "", discountRp: false };

/** Baris pesanan yang masih bersisa. draft = faktur draf yang sedang diubah; tanpa draft semua sisa diusulkan diterima. */
export async function receiveLines(
  branchId: number,
  orderLines: Line[],
  draft: Line[] | null,
  hidePrice = false,
): Promise<EditorLine[]> {
  const open = orderLines.filter((l) => l.qty.gt(l.fulfilledQty) || draft?.some((x) => x.sourceLineId === l.id));
  const saved = draft ? await editorLines(branchId, draft, hidePrice) : [];
  return (await editorLines(branchId, open, hidePrice)).map((line, i) => {
    const left = open[i].qty.sub(open[i].fulfilledQty);
    const mine = saved.find((x) => x.sourceLineId === open[i].id);
    return {
      ...line,
      sourceLineId: open[i].id,
      left: left.toString(),
      qty: draft ? (mine?.qty ?? "0") : qtyText(left),
      price: mine?.price ?? line.price,
      discount: mine?.discount ?? line.discount,
      discountRp: mine?.discountRp ?? line.discountRp,
      serials: mine?.serials ?? [],
    };
  });
}

/** Diskon, biaya, dan pajak dokumen sebagai isian formulir. */
export const editorTerms = (d: {
  discount: string | null;
  otherCost: Prisma.Decimal;
  taxMode: EditorDoc["taxMode"];
  taxRate: Prisma.Decimal;
}) => ({
  discount: d.discount ?? "",
  otherCost: d.otherCost.isZero() ? "" : editable(d.otherCost.toFixed(2)),
  taxMode: d.taxMode,
  taxRate: d.taxMode === "NONE" ? "" : d.taxRate.toString(),
});

/** Pilihan akun faktur tersimpan sebagai isian formulir. */
export const editorAccounts = (d: {
  otherCostSeparate: boolean;
  otherCostFromId: number | null;
  otherCostAccountId: number | null;
  taxAccountId: number | null;
}) => ({
  otherCostSeparate: d.otherCostSeparate,
  otherCostFromId: d.otherCostFromId,
  otherCostAccountId: d.otherCostAccountId,
  taxAccountId: d.taxAccountId,
});

/** Pajak bawaan formulir pembelian baru dari Pengaturan Umum. */
export async function purchaseTax(): Promise<{ taxMode: EditorDoc["taxMode"]; taxRate: string }> {
  const g = await readGeneral();
  return {
    taxMode: g.purchaseTaxMode,
    taxRate: g.purchaseTaxMode === "NONE" ? "" : g.purchaseTaxRate.replace(".", ","),
  };
}

/** Gudang aktif cabang ini; gudang yang terpilih tetap terlihat walau nonaktif, dan server yang menolaknya. */
export const editorWarehouses = (branchId: number, chosen: number | null = null) =>
  prisma.warehouse.findMany({
    where: { branchId, OR: [{ active: true }, { id: chosen ?? 0 }] },
    select: { id: true, name: true },
    orderBy: { id: "asc" },
  });

/** Nomor dokumen dari alamat halaman; null bila bukan bilangan yang sah. */
export function pageId(v: unknown): number | null {
  const id = Number(v);
  return Number.isInteger(id) && id > 0 && id <= 2147483647 ? id : null;
}
