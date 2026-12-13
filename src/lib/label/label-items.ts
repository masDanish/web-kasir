// Data label dari database: barang yang dicetak dan ukuran buatan sendiri.
import type { LabelTemplate, Prisma } from "../../generated/prisma/client";
import { searchItems } from "../catalog/item-search";
import { pickUnitPrice } from "../catalog/pricing";
import { prisma } from "../core/prisma";
import { pricesOfUnit } from "../pos/pos-pricing";
import { parseLabelSize, type LabelItem, type LabelSize } from "./label";

type Tx = Prisma.TransactionClient;

/** Satu baris per satuan, searah itemIds. Harga = harga umum (level 1) untuk 1 satuan, tanpa promo. */
export async function labelItems(db: Tx, itemIds: number[]): Promise<LabelItem[]> {
  const items = await db.item.findMany({
    where: { id: { in: itemIds } },
    include: { units: { include: { unit: true, prices: true }, orderBy: [{ conversion: "asc" }, { id: "asc" }] } },
  });
  // kode item yang sama dengan barcode item lain akan terbaca sebagai item lain itu
  const taken = await db.itemUnit.findMany({
    where: { barcode: { in: items.map((i) => i.code) } },
    select: { barcode: true, itemId: true },
  });
  const byId = new Map(items.map((i) => [i.id, i]));
  return itemIds.flatMap((id): LabelItem[] => {
    const item = byId.get(id);
    if (!item) return [];
    return item.units.map((u) => {
      const base = u.conversion.eq(1);
      const barcode = u.barcode ?? (base ? item.code : null);
      let price: string | null = null;
      try {
        const v = pickUnitPrice(pricesOfUnit(item, u.id), item.priceMode, 1, "1");
        price = `Rp${Number(v).toLocaleString("id-ID", { maximumFractionDigits: 2 })}${base ? "" : `/${u.unit.name}`}`;
      } catch {
        // harga belum diatur: label tetap bisa dicetak tanpa harga
      }
      const clash = !u.barcode && base && taken.some((t) => t.barcode === item.code && t.itemId !== item.id);
      return {
        itemUnitId: u.id,
        itemId: item.id,
        code: item.code,
        name: base ? item.name : `${item.name} (${u.unit.name})`,
        unit: u.unit.name,
        barcode,
        price,
        problem:
          barcode === null
            ? `satuan ${u.unit.name} belum punya barcode`
            : clash
              ? "kode itemnya sama dengan barcode item lain, isi barcode satuannya dulu"
              : null,
      };
    });
  });
}

export type LabelHit = {
  itemId: number;
  code: string;
  name: string;
  units: (LabelItem & { name: string })[];
  defaultUnitId: number;
  exact: boolean;
  blocked: string | null;
  info: string;
};

/** Cari item untuk dicetak labelnya. Satuan yang barcodenya dipindai langsung terpilih. */
export async function labelSearch(q: string): Promise<LabelHit[]> {
  const hits = await searchItems(q, { limit: 20 });
  const rows = await labelItems(
    prisma,
    hits.map((h) => h.itemId),
  );
  return hits.map((h) => {
    const units = rows.filter((r) => r.itemId === h.itemId);
    return {
      itemId: h.itemId,
      code: h.code,
      name: h.name,
      units,
      defaultUnitId: h.scannedUnitRowId ?? units[0]?.itemUnitId ?? 0,
      exact: h.rank === "barcode" || h.rank === "code",
      blocked: units.length === 0 ? "belum punya satuan" : null,
      info: units.map((u) => u.unit).join(", "),
    };
  });
}

export const toSize = (t: LabelTemplate): LabelSize =>
  parseLabelSize({
    name: t.name,
    paper: t.paper,
    width: Number(t.widthMm),
    height: Number(t.heightMm),
    columns: t.columns,
    rows: t.rows,
    pageWidth: Number(t.pageWidthMm),
    pageHeight: Number(t.pageHeightMm),
    marginTop: Number(t.marginTopMm),
    marginLeft: Number(t.marginLeftMm),
    gapX: Number(t.gapXMm),
    gapY: Number(t.gapYMm),
    elements: t.elements,
  });

export const toRow = (t: LabelSize) => ({
  name: t.name,
  paper: t.paper,
  widthMm: t.width,
  heightMm: t.height,
  columns: t.columns,
  rows: t.rows,
  pageWidthMm: t.pageWidth,
  pageHeightMm: t.pageHeight,
  marginTopMm: t.marginTop,
  marginLeftMm: t.marginLeft,
  gapXMm: t.gapX,
  gapYMm: t.gapY,
  elements: t.elements,
});
