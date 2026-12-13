// Aturan promo berjadwal (murni, tanpa database agar bisa diuji).
// Tanggal dan jam promo dibaca sebagai waktu LOKAL cabang. Hari: 1 = Senin ... 7 = Minggu; kosong = setiap hari.
// Jam: berlaku bila mulai <= jam sekarang < selesai (tanpa melewati tengah malam).
// Beberapa promo bisa cocok: prioritas terbesar menang; bila sama, baris khusus satuan menang, lalu promo yang lebih lama.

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

export type PromoLike = {
  id: number;
  active: boolean;
  startDate: Date;
  endDate: Date;
  startTime: string | null;
  endTime: string | null;
  weekdays: number[];
  priority: number;
  items: { itemId: number; itemUnitId: number | null; discount: string }[];
};

const dateOnly = (d: Date) => d.toISOString().slice(0, 10);

export function isPromoActive(p: Omit<PromoLike, "items" | "id" | "priority">, at: LocalParts): boolean {
  if (!p.active) return false;
  if (at.date < dateOnly(p.startDate) || at.date > dateOnly(p.endDate)) return false;
  if (p.weekdays.length > 0 && !p.weekdays.includes(at.weekday)) return false;
  if (p.startTime && p.endTime && !(at.time >= p.startTime && at.time < p.endTime)) return false;
  return true;
}

/** Diskon promo untuk satu item pada satuan tertentu; null bila tidak ada promo yang berlaku. */
export function pickPromoDiscount(
  promos: PromoLike[],
  itemId: number,
  itemUnitId: number | null,
  at: LocalParts,
): { promoId: number; discount: string } | null {
  const found: { promoId: number; priority: number; specific: boolean; discount: string }[] = [];
  for (const p of promos) {
    if (!isPromoActive(p, at)) continue;
    for (const it of p.items) {
      if (it.itemId !== itemId) continue;
      if (it.itemUnitId !== null && it.itemUnitId !== itemUnitId) continue;
      found.push({ promoId: p.id, priority: p.priority, specific: it.itemUnitId !== null, discount: it.discount });
    }
  }
  if (found.length === 0) return null;
  found.sort((a, b) => b.priority - a.priority || Number(b.specific) - Number(a.specific) || a.promoId - b.promoId);
  return { promoId: found[0].promoId, discount: found[0].discount };
}
