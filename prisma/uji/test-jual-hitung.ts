// Uji hitungan penjualan dan komisi, Modul 7 Tugas 2. Data uji berawalan "UJI6H" dan dihapus otomatis.
//   npx tsx prisma/uji/test-jual-hitung.ts
import "dotenv/config";
import { Prisma } from "../../src/generated/prisma/client";
import { commissionOf, goodsValue, returnedCommission, type CommissionTerms } from "../../src/lib/sales/commission";
import { parseCart, PosError, priceCart } from "../../src/lib/pos/pos-pricing";
import { prisma } from "../../src/lib/core/prisma";
import {
  parseSalesPricing,
  priceSale,
  type Approved,
  type OrderPrice,
  type PricedSale,
} from "../../src/lib/sales/sales-pricing";

const D = Prisma.Decimal;
let gagal = 0;
function cek(nama: string, hasil: unknown, harapan: unknown) {
  const ok = String(hasil) === String(harapan);
  if (!ok) gagal++;
  console.log(`${ok ? "OK   " : "GAGAL"} ${nama}: ${hasil}${ok ? "" : ` (seharusnya ${harapan})`}`);
}
async function tolak(nama: string, fn: () => unknown, potongan: string) {
  try {
    await fn();
    gagal++;
    console.log(`GAGAL ${nama}: seharusnya ditolak`);
  } catch (e) {
    const ok = e instanceof PosError && e.message.includes(potongan);
    if (!ok) gagal++;
    console.log(
      `${ok ? "OK   " : "GAGAL"} ${nama}: ${e instanceof PosError ? e.message : `BUKAN PosError: ${String(e)}`}`,
    );
  }
}
async function bersihkan() {
  const item = { code: { startsWith: "UJI6H" } };
  await prisma.promoItem.deleteMany({ where: { item } });
  await prisma.promo.deleteMany({ where: { name: { startsWith: "UJI6H" } } });
  await prisma.itemPrice.deleteMany({ where: { itemUnit: { item } } });
  await prisma.itemUnit.deleteMany({ where: { item } });
  await prisma.item.deleteMany({ where: item });
  await prisma.customer.deleteMany({ where: { code: { startsWith: "UJI6H" } } });
  await prisma.customerGroup.deleteMany({ where: { name: { startsWith: "UJI6H" } } });
  await prisma.unit.deleteMany({ where: { name: { startsWith: "UJI6H" } } });
}
const at = new Date("2026-12-14T03:00:00Z");
const sum = (v: Prisma.Decimal[]) => v.reduce((s, x) => s.add(x), new D(0));

async function main() {
  await bersihkan();
  const pcs = await prisma.unit.create({ data: { name: "UJI6H-pcs" } });
  const dus = await prisma.unit.create({ data: { name: "UJI6H-dus" } });
  const grup = await prisma.customerGroup.create({ data: { name: "UJI6H-grosir", priceLevel: 2, discount: "3" } });
  const plg = await prisma.customer.create({ data: { code: "UJI6H-P", name: "Pelanggan uji", groupId: grup.id } });
  const mk = async (
    code: string,
    data: object,
    harga: { level?: number; minQty?: string; price: string }[],
    isi = "12",
  ) => {
    const it = await prisma.item.create({
      data: {
        code,
        name: code,
        ...data,
        units: {
          create: [
            { unitId: pcs.id, conversion: "1", prices: { create: harga } },
            { unitId: dus.id, conversion: isi },
          ],
        },
      },
      include: { units: { orderBy: { conversion: "asc" } } },
    });
    return {
      id: it.id,
      pcs: it.units.find((u) => u.unitId === pcs.id)!.id,
      dus: it.units.find((u) => u.unitId === dus.id)!.id,
    };
  };
  const A = await mk("UJI6H-A", {}, [{ price: "5000" }]);
  const Q = await mk("UJI6H-Q", { priceMode: "BY_QUANTITY" }, [{ price: "5000" }, { minQty: "10", price: "4500" }]);
  const L = await mk("UJI6H-L", { priceMode: "BY_LEVEL" }, [{ price: "10000" }, { level: 2, price: "9000" }]);
  const P = await mk("UJI6H-PR", {}, [{ price: "10000" }]);
  const H = await mk("UJI6H-H", {}, [], "0.5");
  await prisma.promo.create({
    data: {
      name: "UJI6H-promo",
      startDate: new Date("2026-12-14"),
      endDate: new Date("2026-12-14"),
      items: { create: { itemId: P.id, discount: "20" } },
    },
  });

  type Baris = {
    itemUnitId: number;
    qty: string;
    price?: string | null;
    discount?: string | null;
    sourceLineId?: number;
    [k: string]: unknown;
  };
  type Opsi = {
    customerId?: number;
    discount?: string;
    otherCost?: string;
    taxMode?: "EXCLUDE" | "INCLUDE";
    taxRate?: string;
    canPrice?: boolean;
    approved?: Approved;
    orderLines?: Map<number, OrderPrice>;
    at?: Date;
  };
  const hitung = (lines: Baris[], o: Opsi = {}) =>
    priceSale(
      prisma,
      parseSalesPricing({
        customerId: o.customerId ?? null,
        lines,
        discount: o.discount ?? null,
        otherCost: o.otherCost,
        taxMode: o.taxMode ?? "NONE",
        taxRate: o.taxRate,
      }),
      {
        timezone: "Asia/Jakarta",
        at: o.at ?? at,
        canPrice: o.canPrice ?? false,
        menu: "SALE",
        approved: o.approved,
        orderLines: o.orderLines,
      },
    );
  const satu = async (l: Baris, o: Opsi = {}) => {
    const r = (await hitung([l], o)).lines[0];
    return `${r.unitPrice.toFixed(0)} ${r.discountSource ?? "-"} ${r.net.toFixed(2)}`;
  };
  const total = (r: PricedSale) =>
    `${r.subtotal.toFixed(2)} -${r.discountAmount.toFixed(2)} pajak ${r.tax.toFixed(2)} biaya ${r.otherCost.toFixed(2)} = ${r.total.toFixed(2)}`;

  console.log("-- harga otomatis");
  cek(
    "level dan diskon grup",
    await satu({ itemUnitId: L.pcs, qty: "1" }, { customerId: plg.id }),
    "9000 GROUP 8730.00",
  );
  cek("harga per jumlah", await satu({ itemUnitId: Q.pcs, qty: "10" }), "4500 - 45000.00");
  cek("promo pada tanggal dokumen", await satu({ itemUnitId: P.pcs, qty: "1" }), "10000 PROMO 8000.00");
  cek(
    "dokumen bertanggal sebelum promo",
    await satu({ itemUnitId: P.pcs, qty: "1" }, { at: new Date("2026-12-13T03:00:00Z") }),
    "10000 - 10000.00",
  );
  const sama = [
    { itemUnitId: Q.pcs, qty: "12" },
    { itemUnitId: A.dus, qty: "1.5" },
    { itemUnitId: P.pcs, qty: "3" },
  ];
  const kasir = await priceCart(prisma, parseCart({ customerId: plg.id, discount: null, lines: sama }), {
    timezone: "Asia/Jakarta",
    at,
    canDiscount: false,
    taxMode: "EXCLUDE",
    taxRate: "11",
  });
  cek(
    "total sama persis dengan kasir",
    (await hitung(sama, { customerId: plg.id, taxMode: "EXCLUDE", taxRate: "11" })).total,
    kasir.total,
  );

  console.log("-- harga dan diskon manual");
  const hak = { canPrice: true };
  cek(
    "harga manual, diskon otomatis tetap berlaku",
    await satu({ itemUnitId: P.pcs, qty: "2", price: "9500" }, hak),
    "9500 PROMO 15200.00",
  );
  cek(
    "harga manual per dus, bukan dikali isi",
    await satu({ itemUnitId: A.dus, qty: "2", price: "55000" }, hak),
    "55000 - 110000.00",
  );
  cek(
    "harga manual mengalahkan harga per jumlah",
    await satu({ itemUnitId: Q.pcs, qty: "0.5", price: "4000" }, hak),
    "4000 - 2000.00",
  );
  cek("harga manual 0 (bonus)", await satu({ itemUnitId: A.pcs, qty: "1", price: "0" }, hak), "0 - 0.00");
  cek(
    "multi diskon 4 tingkat",
    await satu({ itemUnitId: A.pcs, qty: "20", discount: "10+5+2+1" }, hak),
    "5000 MANUAL 82952.10",
  );
  await tolak(
    "harga tanpa hak",
    () => hitung([{ itemUnitId: A.pcs, qty: "1", price: "1" }]),
    "Baris 1: Anda tidak punya hak mengubah harga",
  );
  await tolak(
    "diskon baris tanpa hak",
    () => hitung([{ itemUnitId: A.pcs, qty: "1", discount: "5" }]),
    "hak mengubah diskon",
  );
  await tolak(
    "diskon nota tanpa hak",
    () => hitung([{ itemUnitId: A.pcs, qty: "1" }], { discount: "5" }),
    "hak mengubah diskon nota",
  );
  const approved: Approved = { discounts: ["5"], lines: [{ itemUnitId: A.pcs, price: "4800.00", discount: "2" }] };
  cek(
    "nilai yang sudah disetujui boleh dipertahankan",
    await satu({ itemUnitId: A.pcs, qty: "3", price: "4800", discount: "2" }, { approved, discount: "5" }),
    "4800 MANUAL 14112.00",
  );
  await tolak(
    "nilai disetujui tidak berlaku untuk item lain",
    () => hitung([{ itemUnitId: P.pcs, qty: "1", price: "4800" }], { approved }),
    "hak mengubah harga",
  );
  await tolak(
    "kasir tidak bisa menyelipkan harga",
    () =>
      priceCart(
        prisma,
        { customerId: null, discount: null, lines: [{ itemUnitId: A.pcs, qty: "1", discount: null, price: "1" }] },
        { timezone: "Asia/Jakarta", at, canDiscount: false },
      ),
    "hak mengubah harga",
  );
  cek(
    "parseCart kasir membuang harga",
    JSON.stringify(parseCart({ lines: [{ itemUnitId: 1, qty: "1", price: "1" }] }).lines[0]),
    '{"itemUnitId":1,"qty":"1","discount":null,"serials":[]}',
  );

  console.log("-- harga dari pesanan");
  const orderLines = new Map<number, OrderPrice>([
    [71, { itemUnitId: P.pcs, price: new D("8500"), discount: null, discountPerUnit: null }],
    [72, { itemUnitId: A.pcs, price: new D("4000"), discount: "10", discountPerUnit: null }],
  ]);
  cek(
    "harga pesanan, tanpa promo baru",
    await satu({ itemUnitId: P.pcs, qty: "1", sourceLineId: 71 }, { orderLines }),
    "8500 MANUAL 8500.00",
  );
  cek(
    "diskon pesanan ikut",
    await satu({ itemUnitId: A.pcs, qty: "2", sourceLineId: 72 }, { orderLines }),
    "4000 MANUAL 7200.00",
  );
  cek(
    "pemegang hak boleh mengubah harga pesanan",
    await satu({ itemUnitId: A.pcs, qty: "2", sourceLineId: 72, price: "4100" }, { orderLines, canPrice: true }),
    "4100 MANUAL 7380.00",
  );
  await tolak(
    "tanpa hak: ubah harga pesanan",
    () => hitung([{ itemUnitId: A.pcs, qty: "2", sourceLineId: 72, price: "1" }], { orderLines }),
    "hak mengubah harga",
  );
  await tolak(
    "baris pesanan orang lain",
    () => hitung([{ itemUnitId: A.pcs, qty: "2", sourceLineId: 99 }], { orderLines }),
    "baris pesanan tidak ditemukan",
  );
  await tolak(
    "satuan beda dengan pesanan",
    () => hitung([{ itemUnitId: A.dus, qty: "2", sourceLineId: 72 }], { orderLines }),
    "berbeda dengan pesanan",
  );

  console.log("-- total, pajak, biaya lain");
  const contoh = await hitung(
    [
      { itemUnitId: A.pcs, qty: "10" },
      { itemUnitId: L.pcs, qty: "5" },
    ],
    { canPrice: true, discount: "10", otherCost: "15000", taxMode: "EXCLUDE", taxRate: "11" },
  );
  cek(
    "pajak tidak dikenakan pada biaya lain",
    total(contoh),
    "100000.00 -10000.00 pajak 9900.00 biaya 15000.00 = 114900.00",
  );
  cek(
    "uraian tiap baris",
    contoh.lines.map((l) => `${l.goods.toFixed(2)}+${l.tax.toFixed(2)}`).join(" "),
    "45000.00+4950.00 45000.00+4950.00",
  );
  const dalam = await hitung([{ itemUnitId: A.pcs, qty: "1", price: "11100" }], {
    canPrice: true,
    taxMode: "INCLUDE",
    taxRate: "11",
    otherCost: "500",
  });
  cek(
    "pajak termasuk harga",
    `${total(dalam)} | ${dalam.lines[0].goods.toFixed(2)}`,
    "11100.00 -0.00 pajak 1100.00 biaya 500.00 = 11600.00 | 10000.00",
  );

  console.log("-- komisi");
  const sistem = (
    commissionSystem: CommissionTerms["commissionSystem"],
    nilai: string,
    commissionByAmount = false,
  ): CommissionTerms => ({
    commissionSystem,
    commissionByAmount,
    commissionRate: new D(commissionByAmount ? 0 : nilai),
    commissionAmount: new D(commissionByAmount ? nilai : 0),
  });
  const nol = new D(0);
  cek("dasar poin = total - pajak - biaya lain", goodsValue(contoh), "90000");
  cek("dasar poin, pajak termasuk harga", goodsValue(dalam), "10000");
  // dicoba di iPOS 4.0.9.0: 3 x 10.000 - 10% = 27.000, potongan nota 2.000, pajak 12% = 3.000, biaya 1.000, total 29.000
  const ipos = { total: new D(29000), lines: [{ qty: new D(3), net: new D(27000), salesCommission: new D(500) }] };
  const komisi = (t: CommissionTerms, s: Parameters<typeof commissionOf>[1] = ipos, ketik = nol) =>
    commissionOf(t, s, ketik).toFixed(2);
  cek("iPOS: perbarang 10%", komisi(sistem("SALE_PRICE", "10")), "2700.00");
  cek("iPOS: total faktur 10%", komisi(sistem("INVOICE_TOTAL", "10")), "2900.00");
  cek("iPOS: per item 500", komisi(sistem("ITEM", "0")), "1500.00");
  cek("iPOS: tidak aktif, diketik", komisi(sistem("NONE", "0"), ipos, new D(777)), "777.00");
  cek("iPOS: perbarang Rp100", komisi(sistem("SALE_PRICE", "100", true)), "300.00");
  cek("iPOS: total faktur Rp1.000", komisi(sistem("INVOICE_TOTAL", "1000", true)), "1000.00");
  cek("ketikan diabaikan bila sistemnya aktif", komisi(sistem("INVOICE_TOTAL", "10"), ipos, new D(777)), "2900.00");
  const kembar = await hitung(
    [
      { itemUnitId: A.pcs, qty: "10", price: "1000", discount: "0" },
      { itemUnitId: A.pcs, qty: "3", price: "1000", discount: "0" },
      { itemUnitId: L.pcs, qty: "1", price: "0", discount: "0" },
    ],
    { canPrice: true, discount: "50" },
  );
  cek("barang gratis tidak dihitung", komisi(sistem("SALE_PRICE", "500.50", true), kembar), "6506.50");
  cek("perbarang tidak melihat diskon nota", komisi(sistem("SALE_PRICE", "1"), kembar), "130.00");
  cek("total faktur sesudah diskon nota", komisi(sistem("INVOICE_TOTAL", "1"), kembar), "65.00");
  await prisma.itemUnit.update({ where: { id: A.pcs }, data: { salesCommission: "250" } });
  const satuan = await hitung([{ itemUnitId: A.pcs, qty: "13", price: "1000", discount: "0" }], { canPrice: true });
  cek("per item dari satuan yang dijual", komisi(sistem("ITEM", "0"), satuan), "3250.00");
  await prisma.itemUnit.update({ where: { id: A.pcs }, data: { salesCommission: "0" } });

  // retur 1 dari 3 barang nota iPOS di atas: nilai 25.000 / 3 = 8.333,33 dan pajak 1.000
  const kembali = (
    t: Omit<CommissionTerms, "commissionSystem"> & Pick<Retur, "commissionSystem">,
    qty: number,
    k: string,
  ) =>
    returnedCommission(
      { ...t, commission: new D(k), people: 2 },
      [{ ...ipos.lines[0], goods: new D(25000), returnedQty: new D(qty) }],
      qty === 3
        ? { goods: new D(25000), total: new D(28000) }
        : {
            goods: new D(qty).mul(25000).div(3).toDecimalPlaces(2),
            total: new D(qty).mul(28000).div(3).toDecimalPlaces(2),
          },
    ).toFixed(2);
  type Retur = Parameters<typeof returnedCommission>[0];
  cek("retur perbarang 10%", kembali(sistem("SALE_PRICE", "10"), 1, "2700"), "900.00");
  cek("retur perbarang Rp100", kembali(sistem("SALE_PRICE", "100", true), 1, "300"), "100.00");
  cek("retur total faktur 10%", kembali(sistem("INVOICE_TOTAL", "10"), 1, "2900"), "933.33");
  cek("retur total faktur nominal: seluruhnya", kembali(sistem("INVOICE_TOTAL", "1000", true), 1, "1000"), "1000.00");
  cek("retur kedua: tidak melebihi komisinya", kembali(sistem("INVOICE_TOTAL", "1000", true), 2, "1000"), "1000.00");
  cek("retur per item", kembali(sistem("ITEM", "0"), 2, "1500"), "1000.00");
  cek("retur komisi yang diketik", kembali(sistem("NONE", "0"), 3, "777"), "777.00");
  cek("belum ada yang kembali", kembali(sistem("INVOICE_TOTAL", "1000", true), 0, "1000"), "0.00");
  // nota lama, dua sales: (1% x 25.000 + 3 x (100 + 500)) / 2 = 1.025; 1 barang kembali: (83,33 + 600) / 2
  const lama = { ...sistem("NONE", "0"), commissionSystem: null, commissionAmount: new D(100) };
  cek("retur nota lama memakai rumus lama", kembali(lama, 1, "1025"), "341.67");
  cek("retur nota lama habis", kembali(lama, 3, "1025"), "1025.00");

  console.log("-- isian yang ditolak");
  const b = (o: object, d: object = {}) => ({ taxMode: "NONE", lines: [{ itemUnitId: A.pcs, qty: "1", ...o }], ...d });
  await tolak("tanpa barang", () => parseSalesPricing({ lines: [] }), "Belum ada barang");
  await tolak("harga berupa angka (float)", () => parseSalesPricing(b({ price: 5000 })), "harga tidak valid");
  await tolak("harga negatif", () => parseSalesPricing(b({ price: "-1" })), "harga tidak valid");
  await tolak("harga 3 desimal", () => parseSalesPricing(b({ price: "1.005" })), "harga tidak valid");
  await tolak("biaya lain negatif", () => parseSalesPricing(b({}, { otherCost: "-5" })), "Biaya lain");
  await tolak("biaya lain berupa angka", () => parseSalesPricing(b({}, { otherCost: 5 })), "Biaya lain");
  await tolak("pajak 101%", () => parseSalesPricing(b({}, { taxMode: "EXCLUDE", taxRate: "101" })), "Tarif pajak");
  await tolak("cara pajak asing", () => parseSalesPricing(b({}, { taxMode: "X" })), "Cara pajak");
  await tolak("diskon 5 tingkat", () => parseSalesPricing(b({ discount: "1+1+1+1+1" })), "maksimal 4");
  await tolak(
    "jumlah dasar terlalu halus",
    () => hitung([{ itemUnitId: H.dus, qty: "0.0001", price: "1" }], hak),
    "4 angka desimal",
  );
  await tolak("tanpa harga di master", () => hitung([{ itemUnitId: H.pcs, qty: "1" }]), "Harga jual belum diatur");
  cek(
    "total dari browser dibuang",
    (await hitung([{ itemUnitId: A.pcs, qty: "1", total: "1", net: "1" }])).total,
    "5000",
  );

  console.log("-- acak");
  let benih = 20261218;
  const acak = (n: number) => {
    benih = (benih * 1103515245 + 12345) % 2147483648;
    return Math.floor((benih / 2147483648) * n);
  };
  const salah = new Map<string, number>();
  const langgar = (nama: string, kena: boolean) => {
    if (kena) salah.set(nama, (salah.get(nama) ?? 0) + 1);
  };
  const N = 400;
  for (let i = 0; i < N; i++) {
    const lines = Array.from({ length: 1 + acak(8) }, () => ({
      itemUnitId: [A.pcs, A.dus, Q.pcs, L.pcs, P.pcs][acak(5)],
      qty: `${1 + acak(50)}${acak(3) ? "" : ".25"}`,
      price: acak(2) ? `${acak(90000)}.${10 + acak(90)}` : null,
      discount: [null, "10+5", "33.33", "100"][acak(4)],
    }));
    const r = await hitung(lines, {
      canPrice: true,
      customerId: acak(2) ? plg.id : undefined,
      discount: [undefined, "2.5", "10+5+2", "99.99"][acak(4)],
      otherCost: acak(2) ? `${acak(50000)}.${10 + acak(90)}` : "0",
      taxMode: ([undefined, "EXCLUDE", "INCLUDE"] as const)[acak(3)],
      taxRate: "11",
    });
    langgar(
      "goods + pajak + biaya = total",
      !sum(r.lines.map((l) => l.goods))
        .add(r.tax)
        .add(r.otherCost)
        .eq(r.total),
    );
    langgar("jumlah pajak baris = pajak", !sum(r.lines.map((l) => l.tax)).eq(r.tax));
    langgar(
      "goods negatif",
      r.lines.some((l) => l.goods.isNegative()),
    );
    langgar("dasar komisi = jumlah goods", !goodsValue(r).eq(sum(r.lines.map((l) => l.goods))));
  }
  cek(`${N} dokumen acak tanpa pelanggaran`, [...salah].map(([k, v]) => `${k}: ${v}`).join(", ") || "bersih", "bersih");

  await bersihkan();
  console.log(gagal === 0 ? "SEMUA LULUS" : `${gagal} GAGAL`);
  process.exitCode = gagal === 0 ? 0 : 1;
}
main()
  .catch(async (e) => {
    console.error(e);
    await bersihkan().catch(() => undefined);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
