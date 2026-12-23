import { Prisma } from "../../generated/prisma/client";
import { itemExtra, rowsPerUnit, searchItems } from "../catalog/item-search";
import { generalOf } from "../core/app-settings";
import { prisma } from "../core/prisma";

type Tx = Prisma.TransactionClient;
export type PurchaseUnit = { id: number; name: string; conversion: string; price: string }; // price: harga beli terakhir, atau harga pokok satuan bila belum pernah dibeli
export type PurchaseItem = {
  itemId: number;
  code: string;
  name: string;
  units: PurchaseUnit[];
  defaultUnitId: number | null; // satuan yang barcodenya dipindai, atau satuan dasar
  blocked: string | null; // alasan item tidak bisa dibeli
  useSerial: boolean;
  info?: string; // hanya di hasil pencarian per satuan
  extra: string; // merek dan keterangan menurut Pengaturan Umum
};

/** Harga beli terakhir per satuan di satu cabang (sebelum diskon) dari faktur yang masih berlaku. Barang gratis tidak dihitung. */
export async function lastPrices(db: Tx, branchId: number, itemUnitIds: number[]): Promise<Map<number, string>> {
  if (itemUnitIds.length === 0) return new Map();
  const rows = await db.$queryRaw<{ id: number; price: string }[]>`
    SELECT DISTINCT ON (l."itemUnitId") l."itemUnitId" AS id, l."price"::text AS price
    FROM "DocumentLine" l JOIN "Document" d ON d."id" = l."documentId"
    WHERE l."itemUnitId" IN (${Prisma.join(itemUnitIds)}) AND l."price" > 0 AND d."branchId" = ${branchId} AND d."type" = 'PURCHASE' AND d."status" = 'POSTED'
    ORDER BY l."itemUnitId", d."date" DESC, l."id" DESC`;
  return new Map(rows.map((r) => [r.id, r.price]));
}

/** Item untuk layar pembelian, urut sesuai itemIds. */
/** hidePrice = role tidak boleh melihat harga beli terakhir: kolom harga dikosongkan. */
export async function purchaseItems(
  db: Tx,
  branchId: number,
  itemIds: number[],
  hidePrice = false,
): Promise<PurchaseItem[]> {
  const items = await db.item.findMany({
    where: { id: { in: itemIds } },
    include: {
      brand: { select: { name: true } },
      units: { include: { unit: true }, orderBy: [{ conversion: "asc" }, { id: "asc" }] },
    },
  });
  const general = await generalOf(db);
  const prices = await lastPrices(
    db,
    branchId,
    items.flatMap((i) => i.units.map((u) => u.id)),
  );
  const byId = new Map(items.map((i) => [i.id, i]));
  return itemIds.flatMap((id) => {
    const i = byId.get(id);
    if (!i) return [];
    const blocked = !i.active
      ? "Nonaktif"
      : i.type === "ASSEMBLY"
        ? "Rakitan: beli komponennya"
        : i.units.length === 0
          ? "Belum punya satuan"
          : null;
    return [
      {
        itemId: i.id,
        code: i.code,
        name: i.name,
        blocked,
        useSerial: i.useSerial,
        extra: itemExtra(i, general),
        units: i.units.map((u) => ({
          id: u.id,
          name: u.unit.name,
          conversion: u.conversion.toString(),
          price: hidePrice ? "" : (prices.get(u.id) ?? u.cost.toFixed(2)),
        })),
        defaultUnitId: (i.units.find((u) => u.conversion.eq(1)) ?? i.units[0])?.id ?? null,
      },
    ];
  });
}

export async function purchaseSearch(branchId: number, q: string, hidePrice = false): Promise<PurchaseItem[]> {
  const { searchLimit, itemRows } = await generalOf(prisma);
  const hits = await searchItems(q, { limit: searchLimit });
  const scanned = new Map(hits.map((h) => [h.itemId, h.scannedUnitRowId]));
  const items = (
    await purchaseItems(
      prisma,
      branchId,
      hits.map((h) => h.itemId),
      hidePrice,
    )
  ).map((i) => ({ ...i, defaultUnitId: scanned.get(i.itemId) ?? i.defaultUnitId }));
  return rowsPerUnit(
    items,
    itemRows,
    (i) => !!scanned.get(i.itemId),
    (i, unitId) => ({ ...i, defaultUnitId: unitId, info: i.units.find((u) => u.id === unitId)!.name }),
  );
}

/** Supplier aktif untuk dialog pencarian. */
export async function supplierOptions(text: string): Promise<{ id: number; name: string; info: string }[]> {
  const q = text.trim().slice(0, 100);
  const like = { contains: q, mode: "insensitive" as const };
  const rows = await prisma.supplier.findMany({
    where: { active: true, ...(q ? { OR: [{ code: like }, { name: like }, { phone: like }] } : {}) },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    take: 20,
  });
  return rows.map((s) => ({
    id: s.id,
    name: s.name,
    info: [s.code, s.phone, s.creditDays ? `kredit ${s.creditDays} hari` : "tunai"].filter(Boolean).join(" · "),
  }));
}

/** Keterangan supplier di formulir pembelian, seperti panel supplier di iPOS. */
export async function supplierInfo(id: number) {
  const s = await prisma.supplier.findUnique({ where: { id } });
  if (!s) return null;
  return {
    address: s.address ?? "",
    city: s.city ?? "",
    phone: s.phone ?? "",
    contact: s.contactPerson ?? "",
    note: s.note ?? "",
  };
}
