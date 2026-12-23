// Keranjang di browser. Tidak ada harga yang dipercaya dari sini; server selalu menghitung ulang.
import type { PosItem } from "@/lib/pos/pos-catalog";
import type { SalesPick } from "./commission-input";

export type CartRow = {
  itemUnitId: number;
  itemId: number;
  code: string;
  name: string;
  imageVersion: number | null;
  units: { id: number; name: string; conversion?: string }[];
  qty: string;
  useSerial?: boolean;
  serials?: string[];
  extra?: string; // merek dan keterangan
};
export const MAX_SALES = 4;
export type CartState = {
  clientKey: string;
  warehouseId: number;
  rows: CartRow[];
  customer: { id: number; name: string; info: string } | null;
  sales: SalesPick[]; // urutan = posisi 1 sampai 4
  note: string; // nama atau nomor meja saat ditahan
};

// jumlah memakai bilangan bulat skala 10.000 agar 0,1 + 0,2 tetap 0,3
const ZERO = BigInt(0);
const SCALE = BigInt(10_000);
export const isQty = (v: string) => /^\d{1,9}(\.\d{1,4})?$/.test(v) && toScaled(v) > ZERO;
function toScaled(v: string): bigint {
  const [a, b = ""] = v.split(".");
  return BigInt(a) * SCALE + BigInt(b.padEnd(4, "0"));
}
export function addQty(a: string, b: string): string {
  const sum = (isQty(a) ? toScaled(a) : ZERO) + toScaled(b);
  const frac = String(sum % SCALE)
    .padStart(4, "0")
    .replace(/0+$/, "");
  return frac ? `${sum / SCALE}.${frac}` : String(sum / SCALE);
}

/** Dipakai formulir pembelian dan penjualan; keranjang kasir tidak punya isian diskon. */
export const isDiscount = (v: string) => v === "" || /^\d{1,3}(\.\d{1,2})?(\+\d{1,3}(\.\d{1,2})?){0,3}$/.test(v);

export const emptyCart = (warehouseId: number): CartState => ({
  clientKey: crypto.randomUUID(),
  warehouseId,
  rows: [],
  customer: null,
  sales: [],
  note: "",
});

export const hasSerial = (rows: CartRow[], itemId: number, serial: string) =>
  rows.some((r) => r.itemId === itemId && r.serials?.includes(serial));

/** Jumlah serial yang diperlukan baris ini; null bila jumlahnya belum benar atau pecahan. */
export function serialNeedOf(r: CartRow): number | null {
  const n = Number(r.qty) * Number(r.units.find((u) => u.id === r.itemUnitId)?.conversion ?? 1);
  return isQty(r.qty) && Number.isInteger(n) ? n : null;
}

/** Ganti daftar serial sebuah baris. Pada satuan dasar jumlahnya mengikuti banyaknya serial. */
export function withSerials(r: CartRow, serials: string[]): CartRow {
  const base = Number(r.units.find((u) => u.id === r.itemUnitId)?.conversion ?? 1) === 1;
  if (!base) return { ...r, serials };
  const grew = serials.length > (r.serials?.length ?? 0);
  const least = grew && isQty(r.qty) ? Math.ceil(Number(r.qty)) : 1;
  return { ...r, serials, qty: String(Math.max(serials.length, least)) };
}

/** Item dan satuan yang sama digabung ke barisnya, agar harga per jumlah ikut berlaku. */
export function addItem(rows: CartRow[], item: PosItem, qty: string): CartRow[] {
  const at = rows.findIndex((r) => r.itemUnitId === item.unitId);
  if (at >= 0)
    return rows.map((r, i) => {
      if (i !== at) return r;
      const row = { ...r, useSerial: item.useSerial };
      return item.serial ? withSerials(row, [...(r.serials ?? []), item.serial]) : { ...row, qty: addQty(r.qty, qty) };
    });
  const row: CartRow = {
    itemUnitId: item.unitId,
    itemId: item.itemId,
    code: item.code,
    name: item.name,
    imageVersion: item.imageVersion,
    units: item.units.map((u) => ({ id: u.id, name: u.name, conversion: u.conversion })),
    qty: item.serial ? "1" : qty,
    useSerial: item.useSerial,
    serials: item.serial ? [item.serial] : [],
    ...(item.extra && { extra: item.extra }),
  };
  return [...rows, row];
}

/** Ganti satuan; bila satuan itu sudah ada di baris lain, keduanya digabung. */
export function changeUnit(rows: CartRow[], index: number, unitId: number): CartRow[] {
  const same = rows.findIndex((r, i) => i !== index && r.itemUnitId === unitId);
  if (same < 0) return rows.map((r, i) => (i === index ? { ...r, itemUnitId: unitId } : r));
  return rows
    .map((r, i) =>
      i === same && isQty(rows[index].qty)
        ? {
            ...r,
            qty: addQty(r.qty, rows[index].qty),
            serials: [...(r.serials ?? []), ...(rows[index].serials ?? [])],
          }
        : r,
    )
    .filter((_, i) => i !== index);
}

export function loadCart(key: string, warehouseIds: number[]): CartState {
  try {
    const c = JSON.parse(localStorage.getItem(key) ?? "null") as CartState | null;
    if (
      c &&
      typeof c.clientKey === "string" &&
      Array.isArray(c.rows) &&
      warehouseIds.includes(c.warehouseId) &&
      c.rows.every((r) => Number.isInteger(r.itemUnitId) && typeof r.qty === "string" && Array.isArray(r.units))
    ) {
      return { ...emptyCart(c.warehouseId), ...c };
    }
  } catch {
    // penyimpanan rusak atau diblokir: mulai dengan keranjang kosong
  }
  return emptyCart(warehouseIds[0]);
}
export function saveCart(key: string, cart: CartState) {
  try {
    localStorage.setItem(key, JSON.stringify(cart));
  } catch {
    // tidak fatal: keranjang hanya hilang bila halaman dimuat ulang
  }
}
