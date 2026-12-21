// Jalankan: npx tsx prisma/uji/test-beli-hitung.ts   (tidak butuh database)
import { Prisma } from "../../src/generated/prisma/client";
import { allocate } from "../../src/lib/catalog/pricing";
import { computePurchase, type PurchaseInput, type PurchaseLineInput } from "../../src/lib/purchase/purchase-pricing";

const D = Prisma.Decimal;
let gagal = 0;
function cek(nama: string, hasil: string, harapan: string) {
  const ok = hasil === harapan;
  if (!ok) gagal++;
  console.log(`${ok ? "OK   " : "GAGAL"} ${nama}: ${hasil}${ok ? "" : ` (seharusnya ${harapan})`}`);
}
function cekError(nama: string, fn: () => unknown, pesan: string) {
  try {
    fn();
    cek(nama, "tidak ditolak", pesan);
  } catch (e) {
    cek(nama, (e as Error).message, pesan);
  }
}
const b = (qty: string, price: string, x: Partial<PurchaseLineInput> = {}): PurchaseLineInput => ({
  qty,
  price,
  conversion: "1",
  stocked: true,
  ...x,
});
const f = (lines: PurchaseLineInput[], x: Partial<PurchaseInput> = {}) =>
  computePurchase({ lines, taxMode: "NONE", taxRate: "0", ...x });
const total = (r: ReturnType<typeof f>) =>
  `${r.subtotal.toFixed(2)} -${r.discountAmount.toFixed(2)} pajak ${r.tax.toFixed(2)} = ${r.total.toFixed(2)}`;
const hpp = (r: ReturnType<typeof f>) => r.lines.map((l) => l.unitCost.toFixed(6)).join(" ");

// 1. contoh dari pertanyaan aturan: 10 x 10.000, diskon nota 10%, biaya lain 5.000, pajak 11%
const contoh = f([b("10", "10000")], { discount: "10", otherCost: "5000", taxMode: "EXCLUDE", taxRate: "11" });
cek("contoh total", total(contoh), "100000.00 -10000.00 pajak 9900.00 = 104900.00");
cek("contoh HPP per buah (90.000 + 5.000) / 10", hpp(contoh), "9500.000000");
const dalam = f([b("10", "11100")], { taxMode: "INCLUDE", taxRate: "11" });
cek("pajak termasuk harga: total", total(dalam), "111000.00 -0.00 pajak 11000.00 = 111000.00");
cek("pajak termasuk harga: HPP tanpa pajak", hpp(dalam), "10000.000000");

// 2. diskon baris, satuan, dan pembagian
cek(
  "diskon baris 10+5 lalu nota 2",
  total(f([b("2", "50000", { discount: "10+5" })], { discount: "2" })),
  "85500.00 -1710.00 pajak 0.00 = 83790.00",
);
const dus = f([b("2", "60000", { conversion: "24" })]);
cek("2 dus isi 24: jumlah dasar dan HPP", `${dus.lines[0].baseQty} ${hpp(dus)}`, "48 2500.000000");
cek(
  "biaya lain menurut nilai",
  f([b("1", "30000"), b("1", "10000")], { otherCost: "4000" })
    .lines.map((l) => l.cost.toFixed(2))
    .join(" "),
  "33000.00 11000.00",
);
cek(
  "biaya lain tidak masuk jasa",
  f([b("1", "30000"), b("1", "10000", { stocked: false })], { otherCost: "4000" })
    .lines.map((l) => l.cost.toFixed(2))
    .join(" "),
  "34000.00 10000.00",
);
cek(
  "hanya jasa: biaya lain tidak hilang",
  f([b("1", "10000", { stocked: false })], { otherCost: "4000" }).lines[0].cost.toFixed(2),
  "14000.00",
);
cek("barang bonus ikut HPP 0", hpp(f([b("10", "1000"), b("1", "0")])), "1000.000000 0.000000");
cek(
  "semua gratis: biaya lain menurut jumlah",
  hpp(f([b("3", "0"), b("1", "0")], { otherCost: "4000" })),
  "1000.000000 1000.000000",
);
cek("diskon 100%", total(f([b("1", "5000")], { discount: "100" })), "5000.00 -5000.00 pajak 0.00 = 0.00");
const tiga = f([b("3", "0.01"), b("7", "14.29")]);
cek(
  "pembagian tidak habis: nilai stok + pembulatan = cost",
  tiga.lines.map((l) => l.stockValue.add(l.rounding).sub(l.cost).toFixed(2)).join(" "),
  "0.00 0.00",
);
const besar = f([b("1", "100", { conversion: "30001" })]);
cek(
  "100 dibagi 30.001 buah: 1 sen dijurnal sebagai pembulatan",
  `${besar.lines[0].cost} ${besar.lines[0].stockValue} ${besar.lines[0].rounding}`,
  "100 99.99 0.01",
);

// 3. pembagi sen
cek(
  "1 rupiah ke 200 baris, tidak ada yang negatif",
  [
    ...new Set(
      allocate(
        new D(1),
        Array.from({ length: 200 }, () => new D(100)),
      ).map((x) => x.toFixed(2)),
    ),
  ].join(" "),
  "0.01 0.00",
);

// 4. penolakan
cekError("tanpa baris", () => f([]), "Belum ada barang.");
cekError("jumlah 0", () => f([b("0", "1")]), "Baris 1: jumlah harus lebih dari 0.");
cekError("harga negatif", () => f([b("1", "1"), b("1", "-1")]), "Baris 2: harga tidak boleh negatif.");
cekError("biaya lain negatif", () => f([b("1", "1")], { otherCost: "-1" }), "Biaya lain tidak boleh negatif.");
cekError(
  "biaya lain 3 desimal",
  () => f([b("1", "1")], { otherCost: "0.001" }),
  "Biaya lain maksimal 2 angka desimal.",
);
cekError(
  "jumlah dasar terlalu halus",
  () => f([b("0.0001", "1", { conversion: "0.5" })]),
  "Baris 1: jumlah dalam satuan dasar lebih dari 4 angka desimal.",
);
cekError(
  "pajak 101%",
  () => f([b("1", "1")], { taxMode: "EXCLUDE", taxRate: "101" }),
  "Tarif pajak harus 0 sampai 100.",
);

// 4b. pilihan seperti iPOS (2026-12-21): potongan Rp per satuan, biaya lain terpisah, biaya lain ke akun sendiri
const rp = f([b("10", "1000", { discountPerUnit: "500" })]);
cek("potongan Rp500/satuan x 10", `${rp.lines[0].net.toFixed(2)} ${hpp(rp)}`, "5000.00 500.000000");
cek(
  "potongan Rp per satuan dus",
  f([b("2", "60000", { conversion: "24", discountPerUnit: "1200" })]).lines[0].net.toFixed(2),
  "117600.00",
);
cekError(
  "potongan persen dan Rp sekaligus",
  () => f([b("1", "1000", { discount: "10", discountPerUnit: "5" })]),
  "Baris 1: pilih potongan persen atau Rp per satuan, tidak keduanya.",
);
cekError(
  "potongan Rp melebihi harga",
  () => f([b("1", "1000", { discountPerUnit: "1000.01" })]),
  "Baris 1: potongan Rp per satuan melebihi harganya.",
);
const pisah = f([b("10", "1000")], { otherCost: "1000", otherCostSeparate: true });
cek(
  "biaya terpisah: total tanpa biaya, HPP tetap naik",
  `${pisah.total.toFixed(2)} ${hpp(pisah)}`,
  "10000.00 1100.000000",
);
const akunSendiri = f([b("10", "1000")], { otherCost: "1000", otherCostExpensed: true });
cek(
  "biaya ke akun sendiri: total naik, HPP tidak",
  `${akunSendiri.total.toFixed(2)} ${hpp(akunSendiri)}`,
  "11000.00 1000.000000",
);
const keduanya = f([b("10", "1000")], { otherCost: "1000", otherCostSeparate: true, otherCostExpensed: true });
cek("terpisah dan ke akun sendiri", `${keduanya.total.toFixed(2)} ${hpp(keduanya)}`, "10000.00 1000.000000");
cek(
  "tanpa biaya lain: pilihan tidak berlaku",
  `${f([b("1", "1")], { otherCostSeparate: true }).otherCostSeparate}`,
  "false",
);

// 5. acak: 5.000 faktur, hukum yang harus selalu berlaku (benih tetap supaya bisa diulang)
let benih = 20261217;
const acak = (n: number) => {
  benih = (benih * 1103515245 + 12345) % 2147483648;
  return Math.floor((benih / 2147483648) * n);
};
const salah = new Map<string, number>();
let pembulatan = 0;
const N = 5000;
for (let i = 0; i < N; i++) {
  const lines = Array.from({ length: 1 + acak(12) }, () =>
    b(
      `${1 + acak(500)}${acak(4) ? "" : ".25"}`,
      `${acak(8) ? acak(200000) : 0}.${String(acak(100)).padStart(2, "0")}`,
      {
        conversion: ["1", "12", "24", "0.5"][acak(4)],
        discount: [null, "10+5", "33.33", "100"][acak(4)],
        stocked: acak(5) > 0,
      },
    ),
  );
  // sebagian baris memakai potongan Rp per satuan, tidak lebih dari harganya
  for (const l of lines)
    if (!acak(5))
      Object.assign(l, { discount: null, discountPerUnit: new D(l.price).mul(acak(101)).div(100).toFixed(2) });
  const r = f(lines, {
    discount: [null, "2.5", "10+5+2", "99.99"][acak(4)],
    otherCost: acak(2) ? `${acak(50000)}.${10 + acak(90)}` : "0",
    otherCostSeparate: acak(3) === 0,
    otherCostExpensed: acak(3) === 0,
    taxMode: (["NONE", "EXCLUDE", "INCLUDE"] as const)[acak(3)],
    taxRate: "11",
  });
  const langgar = (nama: string, kena: boolean) => {
    if (kena) salah.set(nama, (salah.get(nama) ?? 0) + 1);
  };
  // jurnal faktur selalu seimbang: debit cost + pajak + biaya ke akun sendiri = kredit total + biaya terpisah
  const debit = r.lines.reduce((s, l) => s.add(l.cost), r.tax).add(r.otherCostExpensed ? r.otherCost : 0);
  langgar("debit = kredit", !debit.eq(r.total.add(r.otherCostSeparate ? r.otherCost : 0)));
  langgar(
    "cost tidak negatif",
    r.lines.some((l) => l.cost.isNegative()),
  );
  langgar(
    "cost = nilai stok + pembulatan",
    r.lines.some((l, k) => lines[k].stocked && !l.stockValue.add(l.rounding).eq(l.cost)),
  );
  langgar(
    "pembulatan di bawah 2 sen",
    r.lines.some((l) => l.rounding.abs().gt("0.02")),
  );
  if (r.lines.some((l) => !l.rounding.isZero())) pembulatan++;
}
cek(`${N} faktur acak tanpa pelanggaran`, [...salah].map(([k, v]) => `${k}: ${v}`).join(", ") || "bersih", "bersih");
console.log(`      (${pembulatan} faktur punya selisih sen yang harus dijurnal)`);

console.log(gagal ? `\n${gagal} GAGAL` : "\nSEMUA LULUS");
process.exitCode = gagal ? 1 : 0;
