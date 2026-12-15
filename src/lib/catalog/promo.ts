import { Prisma } from "../../generated/prisma/client";

// Aturan promo berjadwal (murni, tanpa database agar bisa diuji).
// Tanggal dan jam promo dibaca sebagai waktu LOKAL cabang. Hari: 1 = Senin ... 7 = Minggu; kosong = setiap hari.
// Jam: berlaku bila mulai <= jam sekarang < selesai (tanpa melewati tengah malam).
// Sasaran baris promo: satu item (boleh satuan tertentu), semua item satu jenis, atau semua item satu merek.
// Potongan: diskon persen bertingkat ("10+5") atau nominal Rp per satuan yang dijual.
// Beberapa promo bisa cocok: prioritas terbesar menang; bila sama, sasaran paling khusus menang
// (item+satuan > item > merek > jenis), lalu promo yang lebih lama. Susunan ini [perlu dicek di iPOS].

export const WEEKDAY_LABEL: Record<number, string> = {
  1: "Senin",
  2: "Selasa",
  3: "Rabu",
  4: "Kamis",
  5: "Jumat",
  6: "Sabtu",
  7: "Minggu",
};

export type LocalParts = { date: string; time: string; weekday: number }; // date YYYY-MM-DD, time HH:mm

const DAY: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

/** Pecah waktu absolut menjadi tanggal, jam, dan hari menurut zona waktu cabang. */
export function localParts(at: Date, timeZone: string): LocalParts {
  const f = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hourCycle: "h23",
  });
  const p: Record<string, string> = {};
  for (const x of f.formatToParts(at)) p[x.type] = x.value;
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, weekday: DAY[p.weekday] };
}

export type PromoLine = {
  itemId: number | null;
  itemUnitId: number | null;
  categoryId: number | null;
  brandId: number | null;
  discount: string | null;
  discountAmount: Prisma.Decimal | string | null;
};

export type PromoLike = {
  id: number;
  active: boolean;
  startDate: Date;
  endDate: Date;
  startTime: string | null;
  endTime: string | null;
  weekdays: number[];
  priority: number;
  items: PromoLine[];
};

/** Item yang dicari promonya: jenis dan merek ikut menentukan. */
export type PromoTarget = { id: number; categoryId: number | null; brandId: number | null };

/** Seberapa khusus satu baris promo untuk item dan satuan ini; 0 = tidak berlaku. */
export function promoRank(line: PromoLine, item: PromoTarget, itemUnitId: number | null): number {
  if (line.itemId !== null) {
    if (line.itemId !== item.id) return 0;
    if (line.itemUnitId === null) return 3;
    return line.itemUnitId === itemUnitId ? 4 : 0;
  }
  if (line.brandId !== null) return line.brandId === item.brandId ? 2 : 0;
  if (line.categoryId !== null) return line.categoryId === item.categoryId ? 1 : 0;
  return 0;
}

export type PickedPromo = { promoId: number; discount: string | null; amount: Prisma.Decimal | null };

const dateOnly = (d: Date) => d.toISOString().slice(0, 10);

export function isPromoActive(p: Omit<PromoLike, "items" | "id" | "priority">, at: LocalParts): boolean {
  if (!p.active) return false;
  if (at.date < dateOnly(p.startDate) || at.date > dateOnly(p.endDate)) return false;
  if (p.weekdays.length > 0 && !p.weekdays.includes(at.weekday)) return false;
  if (p.startTime && p.endTime && !(at.time >= p.startTime && at.time < p.endTime)) return false;
  return true;
}

/** Promo yang berlaku untuk satu item pada satuan tertentu; null bila tidak ada. Persen atau nominal, tidak keduanya. */
export function pickPromoDiscount(
  promos: PromoLike[],
  item: PromoTarget,
  itemUnitId: number | null,
  at: LocalParts,
): PickedPromo | null {
  let best: { promoId: number; priority: number; rank: number; line: PromoLine } | null = null;
  for (const p of promos) {
    if (!isPromoActive(p, at)) continue;
    for (const line of p.items) {
      const rank = promoRank(line, item, itemUnitId);
      if (rank === 0) continue;
      const better =
        !best ||
        p.priority > best.priority ||
        (p.priority === best.priority && (rank > best.rank || (rank === best.rank && p.id < best.promoId)));
      if (better) best = { promoId: p.id, priority: p.priority, rank, line };
    }
  }
  if (!best) return null;
  const { discount, discountAmount } = best.line;
  return {
    promoId: best.promoId,
    discount: discountAmount === null ? discount : null,
    amount: discountAmount === null ? null : new Prisma.Decimal(discountAmount),
  };
}

/** Syarat database untuk mengambil promo yang mungkin berlaku bagi item-item ini (per item, jenis, atau merek). */
export function promoLineFilter(items: PromoTarget[]) {
  const ids = items.map((i) => i.id);
  const categories = [...new Set(items.flatMap((i) => (i.categoryId === null ? [] : [i.categoryId])))];
  const brands = [...new Set(items.flatMap((i) => (i.brandId === null ? [] : [i.brandId])))];
  return {
    OR: [
      { itemId: { in: ids } },
      ...(categories.length ? [{ categoryId: { in: categories } }] : []),
      ...(brands.length ? [{ brandId: { in: brands } }] : []),
    ],
  };
}
