// Ekspor master ke Excel dengan judul kolom Import Excel, supaya berkasnya bisa diubah lalu diimpor lagi.
import type { Prisma } from "../../generated/prisma/client";
import { baseUnitOf } from "../catalog/item";
import { pageItemIds, type ItemListOptions } from "../catalog/item-search";
import { FIELDS, type Field, type Kind } from "./fields";

type Db = Prisma.TransactionClient;
type Cells = Record<string, string | null | undefined>;

const TYPE: Record<string, string> = {
  GOODS: "Barang",
  SERVICE: "Jasa",
  NON_INVENTORY: "Non Inventory",
  ASSEMBLY: "Rakitan",
};
/** Harga pokok sengaja tidak ikut: mengimpornya kembali akan menimpa harga pokok semua satuan. */
export const exportFields = (kind: Kind): Field[] => FIELDS[kind].filter((f) => f.key !== "costPrice");

async function itemCells(db: Db, q: string, type: ItemListOptions["type"], take: number): Promise<Cells[]> {
  const ids = await pageItemIds(q, 0, take, { type });
  const items = await db.item.findMany({
    where: { id: { in: ids } },
    include: {
      category: true,
      brand: true,
      supplier: { select: { code: true } },
      units: { orderBy: [{ conversion: "asc" }, { id: "asc" }], include: { unit: true, prices: true } },
    },
  });
  const order = new Map(ids.map((id, i) => [id, i]));
  items.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  return items.flatMap((item) => {
    const base = baseUnitOf(item.units);
    return item.units.map((u) => {
      const ownPrice = u.id === base?.id || item.priceMode === "BY_UNIT" || item.priceMode === "BY_LEVEL";
      const price = (level: number) =>
        ownPrice ? u.prices.find((p) => p.level === level && p.minQty.eq(1))?.price.toFixed() : null;
      return {
        code: item.code,
        name: item.name,
        unit: u.unit.name,
        conversion: u.conversion.toFixed(),
        barcode: u.barcode,
        price: price(1),
        price2: price(2),
        price3: price(3),
        price4: price(4),
        // keterangan item hanya dibaca dari baris satuan dasar
        ...(u.id === base?.id && {
          type: TYPE[item.type],
          category: item.category?.name,
          brand: item.brand?.name,
          supplier: item.supplier?.code,
          minStock: item.type === "GOODS" ? item.minStock.toFixed() : null,
          rack: item.rack,
          discount: item.discount,
          description: item.description,
        }),
      };
    });
  });
}

const partyWhere = (q: string, contact: boolean) => {
  const like = { contains: q, mode: "insensitive" as const };
  return q
    ? {
        OR: [
          { code: like },
          { name: like },
          { phone: like },
          { city: like },
          ...(contact ? [{ contactPerson: like }] : []),
        ],
      }
    : {};
};

/** Isi berkas. Saringan `q` dan `type` sama dengan layar daftarnya. `take` sebaiknya satu lebih banyak dari batas baris. */
export async function exportMaster(
  db: Db,
  kind: Kind,
  { q = "", type, take }: { q?: string; type?: ItemListOptions["type"]; take: number },
): Promise<(string | null)[][]> {
  let rows: Cells[];
  const orderBy = [{ name: "asc" as const }, { id: "asc" as const }];
  const same = (r: object) => r as Cells; // nama kolom tabel sama dengan nama isiannya
  if (kind === "item") rows = await itemCells(db, q, type, take);
  else if (kind === "supplier")
    rows = (await db.supplier.findMany({ where: partyWhere(q, true), orderBy, take })).map((s) => ({
      ...same(s),
      creditDays: String(s.creditDays),
    }));
  else
    rows = (
      await db.customer.findMany({
        where: partyWhere(q, false),
        orderBy,
        take,
        include: { group: true, region: true, salesperson: true },
      })
    ).map((c) => ({
      ...same(c),
      creditDays: String(c.creditDays),
      creditLimit: c.creditLimit.toFixed(),
      group: c.group?.name,
      region: c.region?.name,
      salesperson: c.salesperson?.code,
    }));
  return rows.map((r) => exportFields(kind).map((f) => r[f.key] ?? null));
}
