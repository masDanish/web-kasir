// Data label dari database: barang yang dicetak dan ukuran buatan sendiri.
import type { LabelTemplate, Prisma } from "../../generated/prisma/client";
import { searchItems } from "../catalog/item-search";
import { pickUnitPrice } from "../catalog/pricing";
import { prisma } from "../core/prisma";
import { pricesOfUnit } from "../pos/pos-pricing";
import { encodeCost, readCostCode } from "./cost-code";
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
  const code = await readCostCode(db);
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
        cost: encodeCost(code, u.cost.isZero() ? item.costPrice.mul(u.conversion) : u.cost),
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
  units: LabelItem[];
  defaultUnitId: number;
  exact: boolean;
  blocked: string | null;
  info: string;
};

type Found = { itemId: number; code: string; name: string; scannedUnitRowId: number | null; rank?: string };
async function toHits(found: Found[]): Promise<LabelHit[]> {
  const rows = await labelItems(
    prisma,
    found.map((f) => f.itemId),
  );
  return found.map((f) => {
    const units = rows.filter((r) => r.itemId === f.itemId);
    return {
      itemId: f.itemId,
      code: f.code,
      name: f.name,
      units,
      defaultUnitId: f.scannedUnitRowId ?? units[0]?.itemUnitId ?? 0,
      exact: f.rank === "barcode" || f.rank === "code",
      blocked: units.length === 0 ? "belum punya satuan" : null,
      info: units.map((u) => u.unit).join(", "),
    };
  });
}

/** Cari item untuk dicetak labelnya. Satuan yang barcodenya dipindai langsung terpilih. */
export const labelSearch = async (q: string) => toHits(await searchItems(q, { limit: 20 }));

/** Satu item dari tautan di daftar item. null = tidak ada, nonaktif, atau belum punya satuan. */
export async function labelHit(itemId: number): Promise<LabelHit | null> {
  const item = await prisma.item.findFirst({
    where: { id: itemId, active: true },
    select: { id: true, code: true, name: true },
  });
  if (!item) return null;
  const [hit] = await toHits([{ ...item, itemId: item.id, scannedUnitRowId: null }]);
  return hit.blocked ? null : hit;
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
