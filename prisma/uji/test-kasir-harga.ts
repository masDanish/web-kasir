// Uji harga keranjang kasir, Modul 5 Tugas 2. Data uji berawalan "UJI5" dan dihapus otomatis.
//   npx tsx prisma/uji/test-kasir-harga.ts
import "dotenv/config";
import { parseCart, PosError, priceCart } from "../../src/lib/pos/pos-pricing";
import { computeTotals } from "../../src/lib/catalog/pricing";
import { prisma } from "../../src/lib/core/prisma";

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
  const item = { code: { startsWith: "UJI5" } };
  await prisma.promoItem.deleteMany({ where: { OR: [{ item }, { promo: { name: { startsWith: "UJI5" } } }] } });
  await prisma.promo.deleteMany({ where: { name: { startsWith: "UJI5" } } });
  await prisma.groupDiscount.deleteMany({ where: { item } });
  await prisma.itemPrice.deleteMany({ where: { itemUnit: { item } } });
  await prisma.itemUnit.deleteMany({ where: { item } });
  await prisma.item.deleteMany({ where: item });
  await prisma.customer.deleteMany({ where: { code: { startsWith: "UJI5" } } });
  await prisma.customerGroup.deleteMany({ where: { name: { startsWith: "UJI5" } } });
  await prisma.unit.deleteMany({ where: { name: { startsWith: "UJI5" } } });
  await prisma.category.deleteMany({ where: { name: { startsWith: "UJI5" } } });
  await prisma.brand.deleteMany({ where: { name: { startsWith: "UJI5" } } });
}

const at = new Date("2026-12-14T03:00:00Z"); // Senin 10:00 WIB

async function main() {
  await bersihkan();
  const pcs = await prisma.unit.create({ data: { name: "UJI5-pcs" } });
  const dus = await prisma.unit.create({ data: { name: "UJI5-dus" } });
  const grup = await prisma.customerGroup.create({ data: { name: "UJI5-grosir", priceLevel: 2, discount: "3" } });
  const plg = await prisma.customer.create({ data: { code: "UJI5-P", name: "Pelanggan uji", groupId: grup.id } });
  const mati = await prisma.customer.create({ data: { code: "UJI5-M", name: "Pelanggan mati", active: false } });

  type Harga = { level?: number; minQty?: string; price: string }[];
  const mk = async (code: string, data: object, hargaPcs: Harga, hargaDus: Harga = []) => {
    const it = await prisma.item.create({
      data: {
        code,
        name: code,
        ...data,
        units: {
          create: [
            { unitId: pcs.id, conversion: "1", prices: { create: hargaPcs } },
            { unitId: dus.id, conversion: "12", prices: { create: hargaDus } },
          ],
        },
      },
      include: { units: { orderBy: { conversion: "asc" } } },
    });
    return { id: it.id, pcs: it.units[0].id, dus: it.units[1].id };
  };
  const A = await mk("UJI5-A", {}, [{ price: "5000" }]);
  const Q = await mk("UJI5-Q", { priceMode: "BY_QUANTITY" }, [{ price: "5000" }, { minQty: "11", price: "4500" }]);
  const L = await mk("UJI5-L", { priceMode: "BY_LEVEL" }, [{ price: "10000" }, { level: 2, price: "9000" }]);
  const U = await mk("UJI5-U", { priceMode: "BY_UNIT" }, [{ price: "1000" }], [{ price: "11000" }]);
  const I = await mk("UJI5-I", { discount: "5" }, [{ price: "10000" }]);
  const G = await mk("UJI5-G", { discount: "5" }, [{ price: "10000" }]);
  await prisma.groupDiscount.create({ data: { itemId: G.id, groupId: grup.id, minQty: "10", discount: "8" } });
  const P = await mk("UJI5-PR", { discount: "5" }, [{ price: "10000" }]);
  await prisma.promo.create({
    data: {
      name: "UJI5-promo",
      startDate: new Date("2026-12-14"),
      endDate: new Date("2026-12-14"),
      items: { create: { itemId: P.id, discount: "20" } },
    },
  });

  // promo per jenis (persen) dan per merek (nominal Rp per satuan yang dijual)
  const jenis = await prisma.category.create({ data: { name: "UJI5-jenis" } });
  const merek = await prisma.brand.create({ data: { name: "UJI5-merek" } });
  const J = await mk("UJI5-J", { categoryId: jenis.id }, [{ price: "10000" }]);
  const M = await mk("UJI5-MK", { brandId: merek.id, discount: "50" }, [{ price: "10000" }]);
  const JM = await mk("UJI5-JM", { categoryId: jenis.id, brandId: merek.id }, [{ price: "10000" }]);
  const X = await mk("UJI5-X", { categoryId: jenis.id }, [{ price: "1000" }]);
  await prisma.promo.create({
    data: {
      name: "UJI5-promo-kelompok",
      startDate: new Date("2026-12-14"),
      endDate: new Date("2026-12-14"),
      items: {
        create: [
          { categoryId: jenis.id, discount: "10" },
          { brandId: merek.id, discountAmount: "1500" },
          { itemId: X.id, discountAmount: "5000" },
        ],
      },
    },
  });

  // aturan database: tepat satu sasaran dan tepat satu jenis potongan
  const kelompok = await prisma.promo.findFirstOrThrow({ where: { name: "UJI5-promo-kelompok" } });
  const ditolakDb = async (nama: string, data: Record<string, unknown>) => {
    try {
      await prisma.promoItem.create({ data: { promoId: kelompok.id, ...data } as never });
      cek(nama, "diterima", "ditolak database");
    } catch {
      cek(nama, "ditolak database", "ditolak database");
    }
  };
  await ditolakDb("baris dengan item dan jenis sekaligus", { itemId: J.id, categoryId: jenis.id, discount: "5" });
  await ditolakDb("baris tanpa sasaran", { discount: "5" });
  await ditolakDb("satuan khusus pada promo jenis", { categoryId: jenis.id, itemUnitId: J.pcs, discount: "5" });
  await ditolakDb("persen dan nominal sekaligus", { itemId: J.id, discount: "5", discountAmount: "100" });
  await ditolakDb("tanpa potongan", { itemId: J.id });
  await ditolakDb("nominal nol", { itemId: J.id, discountAmount: "0" });

  type Baris = { itemUnitId: number; qty: string; discount?: string | null; [k: string]: unknown };
  const hitung = (
    lines: Baris[],
    o: {
      customerId?: number;
      discount?: string;
      canDiscount?: boolean;
      at?: Date;
      taxMode?: "EXCLUDE" | "INCLUDE";
      taxRate?: string;
    } = {},
  ) =>
    priceCart(prisma, parseCart({ customerId: o.customerId ?? null, discount: o.discount ?? null, lines }), {
      timezone: "Asia/Jakarta",
      at: o.at ?? at,
      canDiscount: o.canDiscount ?? false,
      taxMode: o.taxMode,
      taxRate: o.taxRate,
    });
  const satu = async (l: Baris, o: Parameters<typeof hitung>[1] = {}) => {
    const r = (await hitung([l], o)).lines[0];
    return `${r.unitPrice.toFixed(0)} ${r.discountSource ?? "-"} ${r.net.toFixed(2)}`;
  };

  // harga
  cek("satu harga, pcs", await satu({ itemUnitId: A.pcs, qty: "2" }), "5000 - 10000.00");
  cek("satu harga, dus = 12 x", await satu({ itemUnitId: A.dus, qty: "1" }), "60000 - 60000.00");
  cek("per jumlah 10", await satu({ itemUnitId: Q.pcs, qty: "10" }), "5000 - 50000.00");
  cek("per jumlah 11", await satu({ itemUnitId: Q.pcs, qty: "11" }), "4500 - 49500.00");
  cek("per satuan, dus", await satu({ itemUnitId: U.dus, qty: "1" }), "11000 - 11000.00");
  cek("level umum", await satu({ itemUnitId: L.pcs, qty: "1" }), "10000 - 10000.00");
  cek(
    "level grup 2 + diskon grup",
    await satu({ itemUnitId: L.pcs, qty: "1" }, { customerId: plg.id }),
    "9000 GROUP 8730.00",
  );
  cek("jumlah pecahan", await satu({ itemUnitId: A.pcs, qty: "1.5" }), "5000 - 7500.00");

  // diskon
  cek("diskon item", await satu({ itemUnitId: I.pcs, qty: "1" }), "10000 ITEM 9500.00");
  const tipe = (discountType: "GROUP_LINE" | "GROUP_INVOICE" | "ITEM_LIST") =>
    prisma.customer.update({ where: { id: plg.id }, data: { discountType } });
  await tipe("ITEM_LIST");
  cek(
    "diskon grup per item",
    await satu({ itemUnitId: G.pcs, qty: "10" }, { customerId: plg.id }),
    "10000 GROUP_ITEM 92000.00",
  );
  await tipe("GROUP_LINE");
  cek(
    "tipe potongan per barang mengabaikan potongan di item",
    await satu({ itemUnitId: G.pcs, qty: "10" }, { customerId: plg.id }),
    "10000 GROUP 97000.00",
  );
  cek(
    "di bawah tingkat -> diskon grup",
    await satu({ itemUnitId: G.pcs, qty: "9" }, { customerId: plg.id }),
    "10000 GROUP 87300.00",
  );
  cek("promo mengalahkan diskon item", await satu({ itemUnitId: P.pcs, qty: "1" }), "10000 PROMO 8000.00");
  cek(
    "promo mulai tengah malam cabang",
    await satu({ itemUnitId: P.pcs, qty: "1" }, { at: new Date("2026-12-13T17:00:00Z") }),
    "10000 PROMO 8000.00",
  );
  cek(
    "promo belum mulai",
    await satu({ itemUnitId: P.pcs, qty: "1" }, { at: new Date("2026-12-13T16:59:00Z") }),
    "10000 ITEM 9500.00",
  );
  cek(
    "back office: manual mengalahkan promo",
    await satu({ itemUnitId: P.pcs, qty: "1", discount: "10+5+2" }, { canDiscount: true }),
    "10000 MANUAL 8379.00",
  );
  cek(
    "back office: manual 0 = tanpa diskon",
    await satu({ itemUnitId: P.pcs, qty: "1", discount: "0" }, { canDiscount: true }),
    "10000 MANUAL 10000.00",
  );
  cek("promo per jenis", await satu({ itemUnitId: J.pcs, qty: "2" }), "10000 PROMO 18000.00");
  cek(
    "promo per merek nominal mengalahkan diskon item",
    await satu({ itemUnitId: M.pcs, qty: "2" }),
    "10000 PROMO 17000.00",
  );
  cek("nominal per satuan yang dijual (dus)", await satu({ itemUnitId: M.dus, qty: "1" }), "120000 PROMO 118500.00");
  cek("merek lebih khusus dari jenis", await satu({ itemUnitId: JM.pcs, qty: "1" }), "10000 PROMO 8500.00");
  cek(
    "promo per item mengalahkan jenis; nominal di atas harga = 0",
    await satu({ itemUnitId: X.pcs, qty: "3" }),
    "1000 PROMO 0.00",
  );
  const nominal = (await hitung([{ itemUnitId: M.pcs, qty: "1" }])).lines[0];
  cek(
    "potongan per satuan tercatat",
    `${nominal.discountPerUnit?.toFixed(2)} [${nominal.discountTiers}]`,
    "1500.00 []",
  );
  cek(
    "di luar tanggal promo kelompok",
    await satu({ itemUnitId: J.pcs, qty: "1" }, { at: new Date("2026-12-15T03:00:00Z") }),
    "10000 - 10000.00",
  );
  cek(
    "parseCart membuang potongan nominal dari browser",
    JSON.stringify(parseCart({ lines: [{ itemUnitId: 1, qty: "1", discountPerUnit: "100" }] }).lines[0]),
    '{"itemUnitId":1,"qty":"1","discount":null,"serials":[]}',
  );
  await tolak(
    "kasir tidak bisa mengirim potongan nominal",
    () =>
      priceCart(
        prisma,
        {
          customerId: null,
          discount: null,
          lines: [{ itemUnitId: A.pcs, qty: "1", discount: null, discountPerUnit: "100" }],
        },
        { timezone: "Asia/Jakarta", at, canDiscount: false },
      ),
    "hanya dari promo",
  );
  cek(
    "back office: nominal terikat (dari pesanan) dipakai",
    (
      await priceCart(
        prisma,
        {
          customerId: null,
          discount: null,
          lines: [{ itemUnitId: J.pcs, qty: "2", discount: null, discountPerUnit: "700" }],
        },
        { timezone: "Asia/Jakarta", at, canDiscount: true },
      )
    ).lines[0].net.toFixed(2),
    "18600.00",
  );
  await tolak(
    "diskon baris dari kasir",
    () => hitung([{ itemUnitId: A.pcs, qty: "1", discount: "10" }]),
    "tidak bisa diisi di kasir",
  );
  await tolak(
    "diskon nota dari kasir",
    () => hitung([{ itemUnitId: A.pcs, qty: "1" }], { discount: "10" }),
    "tidak bisa diisi di kasir",
  );

  // harga palsu dari browser
  const palsu = await hitung([{ itemUnitId: A.pcs, qty: "1", price: "1", net: "1", total: "1", conversion: "100" }]);
  cek("harga palsu diabaikan", `${palsu.total.toFixed(2)} ${palsu.lines[0].baseQty.toFixed(0)}`, "5000.00 1");

  // total nota
  const t = await hitung(
    [
      { itemUnitId: A.pcs, qty: "10" },
      { itemUnitId: I.pcs, qty: "1" },
    ],
    { discount: "10+5", canDiscount: true },
  );
  cek(
    "subtotal, diskon nota, total",
    `${t.subtotal.toFixed(2)} ${t.discountAmount.toFixed(2)} ${t.total.toFixed(2)}`,
    "59500.00 8627.50 50872.50",
  );
  const ex = await hitung([{ itemUnitId: A.pcs, qty: "2" }], { taxMode: "EXCLUDE", taxRate: "11" });
  cek("pajak di luar harga", `${ex.tax.toFixed(2)} ${ex.total.toFixed(2)}`, "1100.00 11100.00");
  const inc = await hitung([{ itemUnitId: A.pcs, qty: "2" }], { taxMode: "INCLUDE", taxRate: "11" });
  cek("pajak termasuk harga", `${inc.tax.toFixed(2)} ${inc.total.toFixed(2)}`, "990.99 10000.00");
  const nol = computeTotals({ nets: ["5000"], discount: "100", taxMode: "EXCLUDE", taxRate: "11" });
  cek("diskon nota 100%", `${nol.tax.toFixed(2)} ${nol.total.toFixed(2)}`, "0.00 0.00");

  // penolakan
  const b = (o: object) => ({ lines: [{ itemUnitId: A.pcs, qty: "1", ...o }] });
  await tolak("keranjang kosong", () => parseCart({ lines: [] }), "kosong");
  await tolak("jumlah berupa angka (float)", () => parseCart(b({ qty: 1 })), "jumlah");
  await tolak("jumlah nol", () => parseCart(b({ qty: "0.000" })), "jumlah");
  await tolak("jumlah negatif", () => parseCart(b({ qty: "-1" })), "jumlah");
  await tolak("jumlah 1e5", () => parseCart(b({ qty: "1e5" })), "jumlah");
  await tolak("diskon di atas 100", () => parseCart(b({ discount: "101" })), "maksimal 100");
  await tolak("diskon 5 tingkat", () => parseCart(b({ discount: "1+1+1+1+1" })), "maksimal 4");
  await tolak("satuan tidak ada", () => hitung([{ itemUnitId: 2147483647, qty: "1" }]), "tidak ditemukan");
  await tolak(
    "pelanggan nonaktif",
    () => hitung([{ itemUnitId: A.pcs, qty: "1" }], { customerId: mati.id }),
    "nonaktif",
  );
  await tolak("satuan tanpa harga", () => hitung([{ itemUnitId: Q.dus, qty: "1" }]), "Harga jual belum diatur");
  const ubah = async (nama: string, data: object, potongan: string) => {
    const x = await mk(`UJI5-X${nama}`, data, [{ price: "1" }]);
    await tolak(nama, () => hitung([{ itemUnitId: x.pcs, qty: "1" }]), potongan);
  };
  await ubah("nonaktif", { active: false }, "nonaktif");
  await ubah("tidak-dijual", { forSale: false }, "tidak untuk dijual");
  await tolak(
    "serial pada barang biasa",
    async () => hitung(parseCart(b({ itemUnitId: A.pcs, serials: ["X1"] })).lines),
    "tidak memakai nomor seri",
  );

  await bersihkan();
  console.log("Data uji dihapus.");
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
