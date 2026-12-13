// Jalankan: npx tsx prisma/uji/test-promo.ts   (tidak butuh database)
import { isPromoActive, localParts, pickPromoDiscount, type PromoLike } from "../../src/lib/catalog/promo";

let gagal = 0;
function cek(nama: string, hasil: string, harapan: string) {
  const ok = hasil === harapan;
  if (!ok) gagal++;
  console.log(`${ok ? "OK   " : "GAGAL"} ${nama}: ${hasil}${ok ? "" : ` (seharusnya ${harapan})`}`);
}
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

// zona waktu: 10 Des 2026 06:30 UTC = 13:30 WIB, Kamis (4)
const p1 = localParts(new Date(Date.UTC(2026, 11, 10, 6, 30)), "Asia/Jakarta");
cek("waktu lokal", `${p1.date} ${p1.time} hari ${p1.weekday}`, "2026-12-10 13:30 hari 4");
// 18:00 UTC = 01:00 WIB hari berikutnya (Jumat 11 Des)
const p2 = localParts(new Date(Date.UTC(2026, 11, 10, 18, 0)), "Asia/Jakarta");
cek("lewat tengah malam lokal", `${p2.date} ${p2.time} hari ${p2.weekday}`, "2026-12-11 01:00 hari 5");

const A: PromoLike = {
  id: 1,
  active: true,
  startDate: d("2026-12-01"),
  endDate: d("2026-12-31"),
  startTime: null,
  endTime: null,
  weekdays: [],
  priority: 1,
  items: [{ itemId: 10, itemUnitId: null, discount: "10" }],
};
const B: PromoLike = {
  id: 2,
  active: true,
  startDate: d("2026-12-01"),
  endDate: d("2026-12-31"),
  startTime: "08:00",
  endTime: "12:00",
  weekdays: [5],
  priority: 5,
  items: [{ itemId: 10, itemUnitId: null, discount: "20" }],
};
const at = (date: string, time: string, weekday: number) => ({ date, time, weekday });
const pick = (ps: PromoLike[], unit: number | null, a: ReturnType<typeof at>) => {
  const r = pickPromoDiscount(ps, 10, unit, a);
  return r ? `${r.promoId}:${r.discount}` : "null";
};

cek("Jumat 09:00 -> prioritas tinggi", pick([A, B], 1, at("2026-12-11", "09:00", 5)), "2:20");
cek("Jumat 12:00 -> jam selesai tidak termasuk", pick([A, B], 1, at("2026-12-11", "12:00", 5)), "1:10");
cek("Kamis 09:00 -> bukan hari promo B", pick([A, B], 1, at("2026-12-10", "09:00", 4)), "1:10");
cek("di luar periode", pick([A, B], 1, at("2027-01-01", "09:00", 5)), "null");
cek("batas awal periode termasuk", pick([A], 1, at("2026-12-01", "00:00", 2)), "1:10");
cek("batas akhir periode termasuk", pick([A], 1, at("2026-12-31", "23:59", 4)), "1:10");
cek("promo nonaktif", pick([{ ...A, active: false }], 1, at("2026-12-10", "09:00", 4)), "null");
cek("item lain tidak kena", String(pickPromoDiscount([A], 99, null, at("2026-12-10", "09:00", 4))), "null");

// baris khusus satuan menang pada prioritas sama; satuan lain tidak kena
const U: PromoLike = { ...A, id: 3, priority: 1, items: [{ itemId: 10, itemUnitId: 7, discount: "15" }] };
cek("khusus satuan menang", pick([A, U], 7, at("2026-12-10", "09:00", 4)), "3:15");
cek("satuan lain pakai umum", pick([A, U], 8, at("2026-12-10", "09:00", 4)), "1:10");
cek("hanya promo satuan, satuan lain", pick([U], 8, at("2026-12-10", "09:00", 4)), "null");
// prioritas sama, sama-sama umum: promo lebih lama menang
const A2: PromoLike = { ...A, id: 9, items: [{ itemId: 10, itemUnitId: null, discount: "50" }] };
cek("seri prioritas -> id kecil", pick([A2, A], 1, at("2026-12-10", "09:00", 4)), "1:10");
cek("isPromoActive tanpa jam", String(isPromoActive(A, at("2026-12-10", "23:00", 4))), "true");

console.log(gagal === 0 ? "\nSEMUA LULUS" : `\n${gagal} UJI GAGAL`);
process.exit(gagal === 0 ? 0 : 1);
