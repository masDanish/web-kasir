// Pencarian item dan pratinjau untuk layar persediaan. Hanya membaca.
import { createHash } from "node:crypto";
import { Prisma } from "../../generated/prisma/client";
import { itemExtra, rowsPerUnit, searchItems } from "../catalog/item-search";
import { generalOf } from "../core/app-settings";
import { prisma } from "../core/prisma";
import { explodeAssembly } from "../catalog/assembly";
import { loadAssemblyParts } from "../catalog/assembly-parts";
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
  extra: string; // merek dan keterangan menurut Pengaturan Umum
};

/** Item untuk formulir persediaan, urut sesuai itemIds. */
/** `assembly`: barang rakitan boleh dipilih (item keluar mengeluarkan komponennya). */
export async function stockItems(
  db: Tx,
  itemIds: number[],
  warehouseId: number | null = null,
  assembly = false,
  hide: { cost?: boolean; stock?: boolean } = {}, // batasan role: harga pokok dikosongkan, stok tidak disebut
): Promise<StockItem[]> {
  const items = await db.item.findMany({
    where: { id: { in: itemIds } },
    include: {
      units: { include: { unit: true }, orderBy: [{ conversion: "asc" }, { id: "asc" }] },
      brand: { select: { name: true } },
      image: { select: { updatedAt: true } },
      balances: { where: { warehouseId: warehouseId ?? 0 } },
    },
  });
  const general = await generalOf(db);
  const byId = new Map(items.map((i) => [i.id, i]));
  return itemIds.flatMap((id): StockItem[] => {
    const i = byId.get(id);
    if (!i) return [];
    const base = i.units.find((u) => u.conversion.eq(1)) ?? i.units[0];
    const blocked = !i.active
      ? "nonaktif"
      : i.type !== "GOODS" && !(assembly && i.type === "ASSEMBLY")
        ? "bukan barang, tidak punya stok"
        : !base
          ? "belum punya satuan"
          : null;
    const stock =
      i.type === "ASSEMBLY"
        ? " · rakitan, yang keluar komponennya"
        : warehouseId === null || hide.stock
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
        extra: itemExtra(i, general),
        exact: false,
        baseUnit: base?.unit.name ?? "",
        info: `${base?.unit.name ?? "-"}${stock}`,
        units: i.units.map((u) => ({
          id: u.id,
          name: u.unit.name,
          conversion: u.conversion.toString(),
          cost: hide.cost ? "" : (u.cost.isZero() ? i.costPrice.mul(u.conversion) : u.cost).toFixed(2),
        })),
        defaultUnitId: base?.id ?? 0,
      },
    ];
  });
}

export async function stockSearch(
  q: string,
  warehouseId: number | null,
  assembly = false,
  hide: { cost?: boolean; stock?: boolean } = {},
): Promise<StockItem[]> {
  const { searchLimit, itemRows } = await generalOf(prisma);
  const hits = await searchItems(q, { limit: searchLimit });
  const byId = new Map(hits.map((h) => [h.itemId, h]));
  const items = (
    await stockItems(
      prisma,
      hits.map((h) => h.itemId),
      warehouseId,
      assembly,
      hide,
    )
  ).map((i) => {
    const h = byId.get(i.itemId)!;
    return {
      ...i,
      defaultUnitId: h.scannedUnitRowId ?? i.defaultUnitId,
      exact: h.rank === "barcode" || h.rank === "code",
    };
  });
  return rowsPerUnit(
    items,
    itemRows,
    (i) => !!byId.get(i.itemId)!.scannedUnitRowId,
    (i, unitId) => {
      const unit = i.units.find((u) => u.id === unitId)!;
      return { ...i, defaultUnitId: unitId, info: unit.name === i.baseUnit ? i.info : `${unit.name} · ${i.info}` };
    },
  );
}

export type StockQuote = { lines: { value: string; stock: string; short: boolean }[]; total: string };
/** Nilai tiap baris dan stok gudang saat ini. Baris dengan item yang sama berbagi stok yang sama. */
export async function quoteStock(
  db: Tx,
  type: FormType,
  warehouseId: number,
  input: StockLineInput[],
): Promise<StockQuote> {
  const lines = await loadStockLines(db, input, { assembly: type === "ITEM_OUT" });
  // rakitan: komponen per satu satuan dasar rakitan
  const parts = await loadAssemblyParts(
    db,
    lines.filter((l) => l.assembly).map((l) => l.itemId),
  );
  const recipe = new Map(lines.filter((l) => l.assembly).map((l) => [l.itemId, explodeAssembly(parts, l.itemId, "1")]));
  const ids = [...lines.map((l) => l.itemId), ...[...recipe.values()].flatMap((m) => [...m.keys()])];
  const have = new Map(
    (await db.stockBalance.findMany({ where: { warehouseId, itemId: { in: ids } } })).map((b) => [b.itemId, b.qty]),
  );
  const stocked = new Set(
    (await db.item.findMany({ where: { id: { in: ids }, type: "GOODS" }, select: { id: true } })).map((i) => i.id),
  );
  const used = new Map<number, Prisma.Decimal>();
  const take = (itemId: number, qty: Prisma.Decimal) => {
    const sum = (used.get(itemId) ?? new D(0)).add(qty);
    used.set(itemId, sum);
    return sum.gt(have.get(itemId) ?? new D(0));
  };
  return {
    lines: lines.map((l) => {
      if (!l.assembly) {
        const short = take(l.itemId, l.baseQty);
        return {
          value: l.value.toFixed(2),
          stock: (have.get(l.itemId) ?? new D(0)).toString(),
          short: type !== "ITEM_IN" && short,
        };
      }
      // stok rakitan = berapa yang bisa dibuat dari komponen yang ada
      const per = [...recipe.get(l.itemId)!].filter(([id, q]) => stocked.has(id) && q.gt(0));
      const can = per.reduce(
        (min, [id, q]) => D.min(min, (have.get(id) ?? new D(0)).div(q).toDecimalPlaces(4, D.ROUND_DOWN)),
        new D(per.length === 0 ? 0 : Number.MAX_SAFE_INTEGER),
      );
      let short = per.length === 0;
      for (const [id, q] of per) short = take(id, q.mul(l.baseQty)) || short;
      return { value: l.value.toFixed(2), stock: D.max(can, 0).toString(), short };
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
