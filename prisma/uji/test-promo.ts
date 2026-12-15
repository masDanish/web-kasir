// Jalankan: npx tsx prisma/uji/test-promo.ts   (tidak butuh database)
import {
  isPromoActive,
  localParts,
  pickPromoDiscount,
  promoLineFilter,
  type PromoLike,
  type PromoLine,
} from "../../src/lib/catalog/promo";

let gagal = 0;
function cek(nama: string, hasil: string, harapan: string) {
  const ok = hasil === harapan;
  if (!ok) gagal++;
  console.log(`${ok ? "OK   " : "GAGAL"} ${nama}: ${hasil}${ok ? "" : ` (seharusnya ${harapan})`}`);
}
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
/** Baris promo; bawaan per item 10, semua satuan, diskon persen. */
const baris = (x: Partial<PromoLine>): PromoLine => ({
  itemId: null,
  itemUnitId: null,
  categoryId: null,
  brandId: null,
  discount: null,
  discountAmount: null,
  ...x,
});
// item 10 berjenis 5 dan bermerek 6
const ITEM = { id: 10, categoryId: 5, brandId: 6 };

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
  items: [baris({ itemId: 10, discount: "10" })],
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
  items: [baris({ itemId: 10, discount: "20" })],
};
const at = (date: string, time: string, weekday: number) => ({ date, time, weekday });
const pick = (ps: PromoLike[], unit: number | null, a: ReturnType<typeof at>) => {
  const r = pickPromoDiscount(ps, ITEM, unit, a);
  return r ? `${r.promoId}:${r.discount ?? `Rp${r.amount?.toFixed(2)}`}` : "null";
};

cek("Jumat 09:00 -> prioritas tinggi", pick([A, B], 1, at("2026-12-11", "09:00", 5)), "2:20");
cek("Jumat 12:00 -> jam selesai tidak termasuk", pick([A, B], 1, at("2026-12-11", "12:00", 5)), "1:10");
cek("Kamis 09:00 -> bukan hari promo B", pick([A, B], 1, at("2026-12-10", "09:00", 4)), "1:10");
cek("di luar periode", pick([A, B], 1, at("2027-01-01", "09:00", 5)), "null");
cek("batas awal periode termasuk", pick([A], 1, at("2026-12-01", "00:00", 2)), "1:10");
cek("batas akhir periode termasuk", pick([A], 1, at("2026-12-31", "23:59", 4)), "1:10");
cek("promo nonaktif", pick([{ ...A, active: false }], 1, at("2026-12-10", "09:00", 4)), "null");
cek(
  "item lain tidak kena",
  String(pickPromoDiscount([A], { id: 99, categoryId: null, brandId: null }, null, at("2026-12-10", "09:00", 4))),
  "null",
);

// baris khusus satuan menang pada prioritas sama; satuan lain tidak kena
const U: PromoLike = { ...A, id: 3, priority: 1, items: [baris({ itemId: 10, itemUnitId: 7, discount: "15" })] };
cek("khusus satuan menang", pick([A, U], 7, at("2026-12-10", "09:00", 4)), "3:15");
cek("satuan lain pakai umum", pick([A, U], 8, at("2026-12-10", "09:00", 4)), "1:10");
cek("hanya promo satuan, satuan lain", pick([U], 8, at("2026-12-10", "09:00", 4)), "null");
// prioritas sama, sama-sama umum: promo lebih lama menang
const A2: PromoLike = { ...A, id: 9, items: [baris({ itemId: 10, discount: "50" })] };
cek("seri prioritas -> id kecil", pick([A2, A], 1, at("2026-12-10", "09:00", 4)), "1:10");
cek("isPromoActive tanpa jam", String(isPromoActive(A, at("2026-12-10", "23:00", 4))), "true");

// promo per jenis dan merek, dan potongan nominal
const now = at("2026-12-10", "09:00", 4);
const J: PromoLike = { ...A, id: 20, items: [baris({ categoryId: 5, discount: "5" })] };
const M: PromoLike = { ...A, id: 21, items: [baris({ brandId: 6, discountAmount: "2000" })] };
cek("promo per jenis kena item berjenis sama", pick([J], 1, now), "20:5");
cek("promo per merek nominal", pick([M], 1, now), "21:Rp2000.00");
cek("merek lebih khusus dari jenis", pick([J, M], 1, now), "21:Rp2000.00");
cek("item lebih khusus dari merek", pick([J, M, A], 1, now), "1:10");
cek("item+satuan lebih khusus dari item", pick([A, U, M], 7, now), "3:15");
cek("prioritas mengalahkan kekhususan", pick([A, { ...J, priority: 9 }], 1, now), "20:5");
const lain = { id: 11, categoryId: 8, brandId: null };
cek(
  "jenis lain tidak kena; item tanpa merek tidak kena promo merek",
  String(pickPromoDiscount([J, M], lain, null, now)),
  "null",
);
cek(
  "item tanpa jenis tidak kena promo jenis",
  String(pickPromoDiscount([J], { id: 12, categoryId: null, brandId: 6 }, null, now)),
  "null",
);
const N: PromoLike = { ...A, id: 22, items: [baris({ itemId: 10, discountAmount: "1500.5" })] };
const nominal = pickPromoDiscount([N], ITEM, 1, now);
cek("nominal: diskon persen kosong", String(nominal?.discount), "null");
cek("nominal: jumlah Decimal", nominal?.amount?.toFixed(2) ?? "-", "1500.50");
cek(
  "syarat database: item, jenis, dan merek",
  JSON.stringify(promoLineFilter([ITEM, { id: 11, categoryId: 5, brandId: null }])),
  JSON.stringify({ OR: [{ itemId: { in: [10, 11] } }, { categoryId: { in: [5] } }, { brandId: { in: [6] } }] }),
);
cek(
  "syarat database: tanpa jenis dan merek",
  JSON.stringify(promoLineFilter([{ id: 3, categoryId: null, brandId: null }])),
  JSON.stringify({ OR: [{ itemId: { in: [3] } }] }),
);

console.log(gagal === 0 ? "\nSEMUA LULUS" : `\n${gagal} UJI GAGAL`);
process.exit(gagal === 0 ? 0 : 1);
