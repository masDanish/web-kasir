import { Prisma } from "../../generated/prisma/client";
import { baseUnitOf } from "./item";

type Db = Prisma.TransactionClient;
const D = Prisma.Decimal;
const money = /^\d{1,16}(\.\d{1,2})?$/;

/** Kesalahan isian yang pesannya boleh ditampilkan. */
export class ItemError extends Error {}

/** Barcode boleh kosong; bila diisi harus unik dan tidak sama dengan kode item lain. Hasil: pesan kesalahan atau null. */
export async function checkBarcode(db: Db, barcode: string, own: { unitRowId?: number; itemId?: number } = {}) {
  if (!barcode) return null;
  if (!/^[\x21-\x7E]{1,40}$/.test(barcode)) return "Barcode 1 sampai 40 karakter tanpa spasi.";
  const dup = await db.itemUnit.findFirst({
    where: { barcode, id: { not: own.unitRowId ?? 0 } },
    include: { item: true },
  });
  if (dup) return `Barcode "${barcode}" sudah dipakai item ${dup.item.code} - ${dup.item.name}.`;
  const sameCode = await db.item.findFirst({
    where: { code: { equals: barcode, mode: "insensitive" }, id: { not: own.itemId ?? 0 } },
  });
  return sameCode ? `Barcode "${barcode}" sama dengan kode item ${sameCode.code}.` : null;
}

/** Harga yang diketik, atau harga pokok ditambah markup bila harganya kosong. Keduanya kosong = null. */
export function readPrice(price: string, markup: string, cost: Prisma.Decimal) {
  if (price && !money.test(price)) throw new ItemError("Harga harus angka 0 atau lebih (maks. 2 desimal).");
  if (markup && !/^\d{1,5}(\.\d{1,2})?$/.test(markup))
    throw new ItemError("Markup harus angka 0 atau lebih (maks. 2 desimal).");
  if (!price && !markup) return null;
  if (!price && cost.lte(0))
    throw new ItemError("Harga pokok satuan masih 0, isi harga langsung atau isi harga pokok dulu.");
  const value = price ? new D(price) : cost.mul(new D(100).plus(markup).div(100)).toDecimalPlaces(2, D.ROUND_HALF_UP);
  return { price: value, markupPercent: markup || null };
}

export type NewItem = {
  data: Omit<Prisma.ItemUncheckedCreateInput, "units" | "image" | "components" | "groupDiscounts" | "costPrice"> & {
    costPrice: string;
  };
  image: { mime: string; data: Uint8Array<ArrayBuffer> } | null;
  /** barcode satuan dasar */
  barcode: string;
  /** hanya untuk item yang bukan salinan; salinan memakai satuan, komisi, dan harga item asal */
  unitId: number | null;
  commission: string;
  price: string;
  markup: string;
  /** id item asal bila diduplikasi */
  copyFrom: number | null;
};

/**
 * Buat item beserta satuan dasar dan harga level 1. Salinan membawa satuan, harga, diskon, komponen rakitan, dan
 * gambar item asal; barcode, stok, dan promo tidak ikut. Harus dijalankan di dalam transaksi.
 */
export async function createItem(tx: Db, input: NewItem) {
  const { data, barcode } = input;
  const dup = await tx.item.findFirst({ where: { code: { equals: data.code, mode: "insensitive" } } });
  if (dup) throw new ItemError(`Kode "${data.code}" sudah dipakai.`);
  const bad = await checkBarcode(tx, barcode);
  if (bad) throw new ItemError(bad);
  const cost = new D(data.costPrice);

  if (!input.copyFrom) {
    if (!input.unitId) throw new ItemError("Satuan dasar wajib dipilih.");
    const unit = await tx.unit.findUnique({ where: { id: input.unitId } });
    if (!unit || !unit.active) throw new ItemError("Satuan tidak ditemukan atau nonaktif.");
    if (!money.test(input.commission || "0"))
      throw new ItemError("Komisi sales harus angka 0 atau lebih (maks. 2 desimal).");
    const price = readPrice(input.price, input.markup, cost);
    return tx.item.create({
      data: {
        ...data,
        units: {
          create: {
            unitId: unit.id,
            conversion: "1",
            cost,
            barcode: barcode || null,
            salesCommission: input.commission || "0",
            ...(price && { prices: { create: price } }),
          },
        },
        ...(input.image && { image: { create: input.image } }),
      },
    });
  }

  const from = await tx.item.findUnique({
    where: { id: input.copyFrom },
    include: { units: { include: { prices: true } }, groupDiscounts: true, components: true, image: true },
  });
  const base = from && baseUnitOf(from.units);
  if (!from || !base) throw new ItemError("Item yang diduplikasi tidak ditemukan.");
  const sameCost = cost.eq(from.costPrice);
  const image = input.image ?? (from.image && { mime: from.image.mime, data: from.image.data });
  return tx.item.create({
    data: {
      ...data,
      priceMode: from.priceMode,
      discount: from.discount,
      units: {
        create: from.units.map((u) => ({
          unitId: u.unitId,
          conversion: u.conversion,
          barcode: u.id === base.id ? barcode || null : null,
          // harga pokok diubah di formulir: harga pokok tiap satuan dihitung ulang dari konversinya
          cost: sameCost ? u.cost : cost.mul(u.conversion).toDecimalPlaces(2, D.ROUND_HALF_UP),
          salesCommission: u.salesCommission,
          prices: {
            create: u.prices.map((p) => ({
              level: p.level,
              minQty: p.minQty,
              price: p.price,
              markupPercent: p.markupPercent,
            })),
          },
        })),
      },
      groupDiscounts: {
        create: from.groupDiscounts.map((g) => ({ groupId: g.groupId, minQty: g.minQty, discount: g.discount })),
      },
      ...(data.type === "ASSEMBLY" &&
        from.type === "ASSEMBLY" && {
          components: { create: from.components.map((c) => ({ componentId: c.componentId, qty: c.qty })) },
        }),
      ...(image && { image: { create: image } }),
    },
  });
}
