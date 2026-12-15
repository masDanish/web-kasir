// Jalankan: npx tsx prisma/uji/test-harga.ts   (tidak butuh database)
import {
  applyDiscount,
  computeLine,
  parseDiscount,
  pickDiscount,
  pickGroupItemDiscount,
  pickUnitPrice,
  roundMoney,
  scalePrices,
  toBaseQty,
  type PriceRow,
  discountLabel,
} from "../../src/lib/catalog/pricing";
import { checkDiscount } from "../../src/lib/catalog/discount";

let gagal = 0;
function cek(nama: string, hasil: string, harapan: string) {
  const ok = hasil === harapan;
  if (!ok) gagal++;
  console.log(`${ok ? "OK   " : "GAGAL"} ${nama}: ${hasil}${ok ? "" : ` (seharusnya ${harapan})`}`);
}
function cekError(nama: string, fn: () => unknown) {
  try {
    fn();
    gagal++;
    console.log(`GAGAL ${nama}: tidak error`);
  } catch (e) {
    console.log(`OK    ${nama}: ${(e as Error).message}`);
  }
}

// 1. contoh wajib modul: 100.000 diskon 10+5+2 = 83.790
cek("100000 diskon 10+5+2", roundMoney(applyDiscount("100000", parseDiscount("10+5+2"))).toFixed(2), "83790.00");
// 2. pembulatan hanya di akhir
cek("333 diskon 10+5+2", roundMoney(applyDiscount("333", ["10", "5", "2"])).toFixed(2), "279.02");
// 3. validasi diskon
cek("diskon 5 tingkat ditolak", String(checkDiscount("1+1+1+1+1")), "Diskon maksimal 4 tingkat.");
cek("diskon 4 tingkat diterima", String(checkDiscount("1+1+1+1")), "null");
cek("diskon huruf ditolak", String(checkDiscount("a+5") !== null), "true");
// 4. satuan konversi: 1 dus isi 24, jual 2 dus = 48 satuan dasar
cek("2 dus x 24", toBaseQty("2", "24").toFixed(4), "48.0000");

// 5. harga bertingkat jumlah
const tier: PriceRow[] = [
  { level: 1, minQty: "1", price: "5000" },
  { level: 1, minQty: "11", price: "4500" },
  { level: 1, minQty: "51", price: "4000" },
];
for (const [q, h] of [
  ["1", "5000"],
  ["10", "5000"],
  ["11", "4500"],
  ["50", "4500"],
  ["51", "4000"],
  ["500", "4000"],
  ["0.5", "5000"],
]) {
  cek(`jumlah ${q}`, pickUnitPrice(tier, "BY_QUANTITY", 1, q).toFixed(0), h);
}
cek("mode SINGLE abaikan jumlah", pickUnitPrice(tier, "SINGLE", 1, "100").toFixed(0), "5000");

// 6. level pelanggan
const lvl: PriceRow[] = [
  { level: 1, minQty: "1", price: "10000" },
  { level: 2, minQty: "1", price: "9000" },
];
cek("level 2", pickUnitPrice(lvl, "BY_LEVEL", 2, "1").toFixed(0), "9000");
cek("level 3 kosong -> level 1", pickUnitPrice(lvl, "BY_LEVEL", 3, "1").toFixed(0), "10000");
cekError("tanpa harga", () => pickUnitPrice([], "SINGLE", 1, "1"));

// 7. prioritas sumber diskon (satu saja, tidak ditumpuk)
const p = pickDiscount([
  { source: "ITEM", discount: "5" },
  { source: "GROUP", discount: "3" },
  { source: "PROMO", discount: "20" },
]);
cek("promo menang", `${p.source}:${p.tiers.join("+")}`, "PROMO:20");
const p2 = pickDiscount([
  { source: "ITEM", discount: "5" },
  { source: "GROUP", discount: "" },
]);
cek("kosong dilewati", `${p2.source}:${p2.tiers.join("+")}`, "ITEM:5");

// 8. satu baris lengkap: 2 dus isi 24, harga dus 100000, diskon 10+5+2
const r = computeLine({
  qty: "2",
  conversion: "24",
  priceMode: "SINGLE",
  level: 1,
  prices: [{ level: 1, minQty: "1", price: "100000" }],
  discounts: [{ source: "ITEM", discount: "10+5+2" }],
});
cek("baris: kotor", r.gross.toFixed(2), "200000.00");
cek("baris: bersih", r.net.toFixed(2), "167580.00");
cek("baris: potongan", r.discountAmount.toFixed(2), "32420.00");
cek("baris: stok dasar", r.baseQty.toFixed(4), "48.0000");
cekError("jumlah 0", () =>
  computeLine({ qty: "0", conversion: "1", priceMode: "SINGLE", level: 1, prices: lvl, discounts: [] }),
);

// 9. mode SINGLE: satuan lain mengikuti harga dasar x konversi
const dus = scalePrices([{ level: 1, minQty: "1", price: "5000" }], "12");
cek("dus = 12 x 5000", pickUnitPrice(dus, "SINGLE", 1, "1").toFixed(2), "60000.00");

// 10. diskon grup per item (tingkat jumlah)
const gd = [
  { groupId: 1, minQty: "1", discount: "5" },
  { groupId: 1, minQty: "10", discount: "10+5" },
];
cek("grup 1 jumlah 5", String(pickGroupItemDiscount(gd, 1, "5")), "5");
cek("grup 1 jumlah 10", String(pickGroupItemDiscount(gd, 1, "10")), "10+5");
cek("grup 2 tanpa diskon", String(pickGroupItemDiscount(gd, 2, "10")), "null");
cek("tanpa grup", String(pickGroupItemDiscount(gd, null, "10")), "null");
cek("jumlah di bawah tingkat", String(pickGroupItemDiscount(gd, 1, "0.5")), "null");

// 10. potongan nominal (promo Rp per satuan yang dijual)
const satu = [{ level: 1, minQty: "0", price: "10000" }];
const nom = (qty: string, amount: string, more: { source: "MANUAL" | "PROMO" | "ITEM"; discount: string }[] = []) =>
  computeLine({
    qty,
    conversion: "1",
    priceMode: "SINGLE",
    level: 1,
    prices: satu,
    discounts: [{ source: "PROMO", discount: null, amount }, ...more],
  });
const n1 = nom("3", "2000");
cek(
  "nominal 2.000 x 3 dari 30.000",
  `${n1.net.toFixed(2)} ${n1.discountAmount.toFixed(2)} ${n1.discountSource}`,
  "24000.00 6000.00 PROMO",
);
cek("nominal: tingkat persen kosong", `${n1.discountTiers.length} ${n1.discountPerUnit?.toFixed(2)}`, "0 2000.00");
cek("nominal tidak membuat harga minus", nom("2", "15000").net.toFixed(2), "0.00");
cek("nominal x jumlah pecahan dibulatkan half-up (499,995 -> 500)", nom("1.5", "333.33").net.toFixed(2), "14500.00");
cek(
  "manual persen mengalahkan promo nominal",
  nom("1", "2000", [{ source: "MANUAL", discount: "10" }]).net.toFixed(2),
  "9000.00",
);
cek(
  "manual 0 menolak promo nominal",
  nom("1", "2000", [{ source: "MANUAL", discount: "0" }]).net.toFixed(2),
  "10000.00",
);
cek(
  "promo nominal mengalahkan diskon item",
  nom("1", "500", [{ source: "ITEM", discount: "50" }]).net.toFixed(2),
  "9500.00",
);
cek("label nominal", discountLabel(n1), "Rp2.000/satuan");
cek("label persen", discountLabel({ discountTiers: ["10", "5"], discountPerUnit: null }), "10+5");
cekError("nominal minus ditolak", () => nom("1", "-1"));
cekError("nominal 3 desimal ditolak", () => nom("1", "1.005"));

console.log(gagal === 0 ? "\nSEMUA LULUS" : `\n${gagal} UJI GAGAL`);
process.exit(gagal === 0 ? 0 : 1);
