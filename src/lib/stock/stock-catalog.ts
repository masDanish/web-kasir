// Pencarian item dan pratinjau untuk layar persediaan. Hanya membaca.
import { createHash } from "node:crypto";
import { Prisma } from "../../generated/prisma/client";
import { searchItems } from "../catalog/item-search";
import { prisma } from "../core/prisma";
import { loadStockLines, type FormType, type StockDoc, type StockLineInput } from "./stock-doc";

const D = Prisma.Decimal;
type Tx = Prisma.TransactionClient;
export type StockUnit = { id: number; name: string; conversion: string; cost: string }; // cost: harga pokok satuan dari master
export type StockItem = {
  itemId: number;
  code: string;
  name: string;
  imageVersion: number | null;
  units: StockUnit[];
  defaultUnitId: number; // satuan yang barcodenya dipindai, atau satuan dasar
  baseUnit: string;
  exact: boolean;
  blocked: string | null; // alasan item tidak bisa dipakai di dokumen persediaan
  info: string;
  useSerial: boolean;
};

/** Item untuk formulir persediaan, urut sesuai itemIds. */
export async function stockItems(db: Tx, itemIds: number[], warehouseId: number | null = null): Promise<StockItem[]> {
  const items = await db.item.findMany({
    where: { id: { in: itemIds } },
    include: {
      units: { include: { unit: true }, orderBy: [{ conversion: "asc" }, { id: "asc" }] },
      image: { select: { updatedAt: true } },
      balances: { where: { warehouseId: warehouseId ?? 0 } },
    },
  });
  const byId = new Map(items.map((i) => [i.id, i]));
  return itemIds.flatMap((id): StockItem[] => {
    const i = byId.get(id);
    if (!i) return [];
    const base = i.units.find((u) => u.conversion.eq(1)) ?? i.units[0];
    const blocked = !i.active
      ? "nonaktif"
      : i.type !== "GOODS"
        ? "bukan barang, tidak punya stok"
        : !base
          ? "belum punya satuan"
          : null;
    const stock =
      warehouseId === null
        ? ""
        : ` · stok ${Number(i.balances[0]?.qty ?? 0).toLocaleString("id-ID", { maximumFractionDigits: 4 })} ${base?.unit.name ?? ""}`;
    return [
      {
        itemId: i.id,
        code: i.code,
        name: i.name,
        imageVersion: i.image?.updatedAt.getTime() ?? null,
        blocked,
        useSerial: i.useSerial,
        exact: false,
        baseUnit: base?.unit.name ?? "",
        info: `${base?.unit.name ?? "-"}${stock}`,
        units: i.units.map((u) => ({
          id: u.id,
          name: u.unit.name,
          conversion: u.conversion.toString(),
          cost: (u.cost.isZero() ? i.costPrice.mul(u.conversion) : u.cost).toFixed(2),
        })),
        defaultUnitId: base?.id ?? 0,
      },
    ];
  });
}

export async function stockSearch(q: string, warehouseId: number | null): Promise<StockItem[]> {
  const hits = await searchItems(q, { limit: 20 });
  const byId = new Map(hits.map((h) => [h.itemId, h]));
  return (
    await stockItems(
      prisma,
      hits.map((h) => h.itemId),
      warehouseId,
    )
  ).map((i) => {
    const h = byId.get(i.itemId)!;
    return {
      ...i,
      defaultUnitId: h.scannedUnitRowId ?? i.defaultUnitId,
      exact: h.rank === "barcode" || h.rank === "code",
    };
  });
}

export type StockQuote = { lines: { value: string; stock: string; short: boolean }[]; total: string };
/** Nilai tiap baris dan stok gudang saat ini. Baris dengan item yang sama berbagi stok yang sama. */
export async function quoteStock(
  db: Tx,
  type: FormType,
  warehouseId: number,
  input: StockLineInput[],
): Promise<StockQuote> {
  const lines = await loadStockLines(db, input);
  const have = new Map(
    (await db.stockBalance.findMany({ where: { warehouseId, itemId: { in: lines.map((l) => l.itemId) } } })).map(
      (b) => [b.itemId, b.qty],
    ),
  );
  const used = new Map<number, Prisma.Decimal>();
  return {
    lines: lines.map((l) => {
      const stock = have.get(l.itemId) ?? new D(0);
      const sum = (used.get(l.itemId) ?? new D(0)).add(l.baseQty);
      used.set(l.itemId, sum);
      return { value: l.value.toFixed(2), stock: stock.toString(), short: type !== "ITEM_IN" && sum.gt(stock) };
    }),
    total: lines.reduce((s, l) => s.add(l.value), new D(0)).toFixed(2),
  };
}

/** Sidik isi draf. Dikirim bersama tombol posting supaya yang diposting sama dengan yang dilihat pengguna. */
export const draftStamp = (
  d: Pick<StockDoc, "date" | "fromWarehouseId" | "toWarehouseId"> & {
    lines: { itemUnitId: number; qty: Prisma.Decimal; cost: Prisma.Decimal; serialNos: string[] }[];
  },
) =>
  [
    d.date.getTime(),
    d.fromWarehouseId,
    d.toWarehouseId,
    ...d.lines.map((l) => `${l.itemUnitId}:${l.qty}:${l.cost}`),
    createHash("sha1")
      .update(JSON.stringify(d.lines.map((l) => l.serialNos)))
      .digest("hex"),
  ].join("|");
