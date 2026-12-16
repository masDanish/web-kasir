// Ubah banyak harga jual sekaligus: saringan, baris yang bisa diubah, penyimpanan, dan ekspor Excel.
import { Prisma } from "../../generated/prisma/client";
import { FIELDS } from "../import/fields";
import { baseUnitOf } from "./item";
import { ItemError } from "./item-create";
import { fitsMode, MODES, type Mode } from "./item-price";

type Db = Prisma.TransactionClient;
const D = Prisma.Decimal;

export type SheetFilter = { q: string; categoryId?: number; brandId?: number; rack?: string; mode?: Mode };
const first = (v: string | string[] | undefined | null) => ((Array.isArray(v) ? v[0] : v) ?? "").trim().slice(0, 100);

export function readSheetFilter(
  sp: Partial<Record<"q" | "jenis" | "merek" | "rak" | "mode", string | string[] | null>>,
): SheetFilter {
  const id = (v: string) => (/^\d{1,9}$/.test(v) && Number(v) > 0 ? Number(v) : undefined);
  return {
    q: first(sp.q),
    categoryId: id(first(sp.jenis)),
    brandId: id(first(sp.merek)),
    rack: first(sp.rak) || undefined,
    mode: MODES.find((m) => m === first(sp.mode)),
  };
}

/** Saringan yang aktif sebagai isi alamat halaman. */
export const sheetParams = (f: SheetFilter): Record<string, string> => ({
  ...(f.q && { q: f.q }),
  ...(f.categoryId && { jenis: String(f.categoryId) }),
  ...(f.brandId && { merek: String(f.brandId) }),
  ...(f.rack && { rak: f.rack }),
  ...(f.mode && { mode: f.mode }),
});

const like = (v: string) => ({ contains: v, mode: "insensitive" as const });
export const sheetWhere = (f: SheetFilter): Prisma.ItemWhereInput => ({
  active: true,
  categoryId: f.categoryId,
  brandId: f.brandId,
  priceMode: f.mode,
  ...(f.rack && { rack: like(f.rack) }),
  ...(f.q && { OR: [{ code: like(f.q) }, { name: like(f.q) }, { units: { some: { barcode: like(f.q) } } }] }),
});

const sheetSelect = {
  id: true,
  code: true,
  name: true,
  priceMode: true,
  units: {
    orderBy: [{ conversion: "asc" }, { id: "asc" }],
    select: {
      id: true,
      conversion: true,
      cost: true,
      unit: { select: { name: true } },
      prices: {
        orderBy: [{ level: "asc" }, { minQty: "asc" }],
        select: { level: true, minQty: true, price: true },
      },
    },
  },
} as const satisfies Prisma.ItemSelect;

export const loadItemSheet = (db: Db, id: number) => db.item.findUnique({ where: { id }, select: sheetSelect });

export const loadSheet = (db: Db, f: SheetFilter, skip: number, take: number) =>
  db.item.findMany({
    where: sheetWhere(f),
    orderBy: [{ name: "asc" }, { id: "asc" }],
    skip,
    take,
    select: sheetSelect,
  });
type SheetItem = Awaited<ReturnType<typeof loadSheet>>[number];

/** Baris harga satu item. Satuan yang harganya dihitung dari satuan dasar tidak ikut; satuan tanpa harga tampil kosong. */
export function sheetRows(item: SheetItem) {
  const base = baseUnitOf(item.units);
  return item.units
    .filter((u) => item.priceMode !== "SINGLE" || u.id === base?.id)
    .flatMap((u) =>
      (u.prices.length ? u.prices : [{ level: 1, minQty: new D(1), price: null }]).map((p) => ({
        key: `${u.id}:${p.level}:${p.minQty.toFixed()}`,
        unit: u.unit.name,
        conversion: u.conversion,
        cost: u.cost,
        ...p,
      })),
    );
}

export type PriceChange = { key: string; old: string; price: string };

/** Simpan harga yang berubah, semuanya atau tidak sama sekali. `old` harus masih sama dengan yang tersimpan. */
export async function savePrices(tx: Db, changes: PriceChange[]): Promise<number> {
  const parsed = changes.map((c) => {
    const m = /^(\d{1,9}):(\d{1,2}):(\d{1,10}(?:\.\d{1,4})?)$/.exec(c.key);
    if (!m || new D(m[3]).lte(0)) throw new ItemError("Baris harga tidak valid.");
    return { ...c, unitRowId: Number(m[1]), level: Number(m[2]), minQty: new D(m[3]) };
  });
  const units = new Map(
    (
      await tx.itemUnit.findMany({
        where: { id: { in: parsed.map((c) => c.unitRowId) } },
        include: { unit: true, prices: true, item: { select: { code: true, priceMode: true } } },
      })
    ).map((u) => [u.id, u]),
  );
  let saved = 0;
  for (const c of parsed) {
    const u = units.get(c.unitRowId);
    if (!u) throw new ItemError("Satuan item tidak ditemukan. Muat ulang halaman.");
    const where = `${u.item.code} (${u.unit.name})`;
    if (!/^\d{1,16}(\.\d{1,2})?$/.test(c.price))
      throw new ItemError(
        c.price
          ? `Harga ${where} harus angka 0 atau lebih (maks. 2 desimal).`
          : `Harga ${where} kosong. Untuk menghapus harga, buka halaman Harga item itu.`,
      );
    const now = u.prices.find((p) => p.level === c.level && p.minQty.eq(c.minQty));
    if ((now?.price.toFixed(2) ?? "") !== c.old)
      throw new ItemError(`Harga ${where} sudah diubah orang lain. Muat ulang halaman.`);
    if (now?.price.eq(c.price)) continue;
    if (!now && (u.prices.length > 0 || c.level !== 1 || !c.minQty.eq(1)))
      throw new ItemError(`Baris harga ${where} sudah tidak ada. Muat ulang halaman.`);
    if (!fitsMode(u.item.priceMode, c, u.conversion.eq(1)))
      throw new ItemError(`Cara harga ${where} sudah berubah. Muat ulang halaman.`);
    const changed = now
      ? await tx.itemPrice.updateMany({
          where: { id: now.id, price: now.price },
          data: { price: c.price, markupPercent: null },
        })
      : await tx.itemPrice.createMany({
          data: [{ itemUnitId: u.id, level: 1, minQty: 1, price: c.price }],
          skipDuplicates: true,
        });
    if (changed.count !== 1) throw new ItemError(`Harga ${where} sudah diubah orang lain. Muat ulang halaman.`);
    saved++;
  }
  return saved;
}

// Harga pokok sengaja tidak ikut: mengimpornya kembali akan menimpa harga pokok semua satuan.
const EXPORT_KEYS = ["code", "name", "unit", "conversion", "price", "price2", "price3", "price4"];
export const EXPORT_FIELDS = EXPORT_KEYS.map((k) => FIELDS.item.find((f) => f.key === k)!);

/** Baris Excel yang bisa diimpor lagi lewat Import Excel. Harga bertingkat jumlah selain mulai 1 dan level 5 ke atas tidak ikut. */
export function exportRows(items: SheetItem[]): (string | null)[][] {
  return items.flatMap((item) => {
    const base = baseUnitOf(item.units);
    return item.units
      .filter((u) => u.id === base?.id || item.priceMode === "BY_UNIT" || item.priceMode === "BY_LEVEL")
      .map((u) => [
        item.code,
        item.name,
        u.unit.name,
        u.conversion.toFixed(),
        ...[1, 2, 3, 4].map(
          (level) => u.prices.find((p) => p.level === level && p.minQty.eq(1))?.price.toFixed() ?? null,
        ),
      ]);
  });
}
