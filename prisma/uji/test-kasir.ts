// Uji simpan nota kasir, Modul 5 Tugas 4 dan 5. Memakai cabang uji sendiri (UJI5), dihapus otomatis.
//   npx tsx prisma/uji/test-kasir.ts
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { Prisma } from "../../src/generated/prisma/client";
import { JournalError } from "../../src/lib/accounting/journal";
import { holdSale, listHeld, loadHeld, parseHold, removeHeld } from "../../src/lib/pos/pos-held";
import { PosError } from "../../src/lib/pos/pos-pricing";
import { allocate } from "../../src/lib/catalog/pricing";
import { parseSale, postSale } from "../../src/lib/pos/pos-sale";
import { cashHints, senText, toSen } from "../../src/app/kasir/money";
import {
  DEFAULT_POS_SETTINGS,
  parsePosSettings,
  readPosSettings,
  receiptLogo,
  savePosSettings,
} from "../../src/lib/pos/pos-settings";
import { readReason, voidSale } from "../../src/lib/pos/pos-void";
import { prisma } from "../../src/lib/core/prisma";
import { loadReceipt } from "../../src/lib/pos/receipt";
import { closeShift, openShift, shiftSummary } from "../../src/lib/pos/shift";
import { postStockIn, verifyBalances, verifyLayers } from "../../src/lib/stock/stock";
import { netTidakCocok } from "./periksa-net";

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
    const ok = (e instanceof PosError || e instanceof JournalError) && e.message.includes(potongan);
    if (!ok) gagal++;
    console.log(`${ok ? "OK   " : "GAGAL"} ${nama}: ${e instanceof Error ? e.message : String(e)}`);
  }
}

async function bersihkan() {
  const branch = { code: { startsWith: "UJI5" } };
  const item = { code: { startsWith: "UJI5" } };
  await prisma.paymentAllocation.deleteMany({ where: { payment: { branch } } });
  await prisma.payment.deleteMany({ where: { branch } });
  await prisma.documentLineComponent.deleteMany({ where: { documentLine: { document: { branch } } } });
  await prisma.documentLine.deleteMany({ where: { document: { branch } } });
  // aturan poin di database yang dipakai bisa aktif, jadi penjualan uji ikut mendapat poin
  await prisma.pointMovement.deleteMany({ where: { branch, reversesId: { not: null } } });
  await prisma.pointMovement.deleteMany({ where: { branch } });
  await prisma.documentSales.deleteMany({ where: { document: { branch } } });
  await prisma.document.deleteMany({ where: { branch } });
  await prisma.cashDrawerEntry.deleteMany({ where: { shift: { branch } } });
  await prisma.cashierShift.deleteMany({ where: { branch } });
  await prisma.journalLine.deleteMany({ where: { journal: { branch } } });
  await prisma.journal.deleteMany({ where: { branch } });
  const refs = await prisma.stockMovement.findMany({
    where: { item },
    select: { refType: true, refNo: true },
    distinct: ["refType", "refNo"],
  });
  for (const r of refs) await prisma.stockPosting.deleteMany({ where: r });
  await prisma.stockLayerUsage.deleteMany({ where: { movement: { item } } });
  await prisma.stockMovement.deleteMany({ where: { item } });
  await prisma.stockLayer.deleteMany({ where: { item } });
  await prisma.stockBalance.deleteMany({ where: { item } });
  await prisma.assemblyPart.deleteMany({ where: { assembly: item } });
  await prisma.itemPrice.deleteMany({ where: { itemUnit: { item } } });
  await prisma.itemUnit.deleteMany({ where: { item } });
  await prisma.item.deleteMany({ where: item });
  await prisma.unit.deleteMany({ where: { name: { startsWith: "UJI5" } } });
  await prisma.salesperson.deleteMany({ where: { code: { startsWith: "UJI5" } } });
  await prisma.bank.deleteMany({ where: { name: { startsWith: "UJI5" } } });
  await prisma.eMoneyProduct.deleteMany({ where: { name: { startsWith: "UJI5" } } });
  await prisma.accountMapping.deleteMany({ where: { branch } });
  await prisma.setting.deleteMany({
    where: { key: { in: (await prisma.branch.findMany({ where: branch })).map((b) => `pos:${b.id}`) } },
  });
  await prisma.account.deleteMany({ where: { code: { startsWith: "UJI5" } } });
  await prisma.numberSequence.deleteMany({ where: { branch } });
  await prisma.warehouse.deleteMany({ where: { branch } });
  await prisma.user.deleteMany({ where: { username: { startsWith: "uji5" } } });
  await prisma.role.deleteMany({ where: { name: { startsWith: "UJI5" } } });
  await prisma.branch.deleteMany({ where: branch });
}

async function main() {
  await bersihkan();
  cek(
    "ketikan uang",
    ["100000", "100.000", "1.234.567,5", "5000.50", "0"].map((x) => senText(toSen(x)!)).join(" "),
    "100000.00 100000.00 1234567.50 5000.50 0.00",
  );
  cek("ketikan uang ditolak", ["", "1.00.000", "100.0000", "1e5", "-5", "10,555", "abc"].map(toSen).join(), ",,,,,,");
  cek("saran uang tunai", cashHints(1272500).map(senText).join(" "), "12725.00 13000.00 15000.00 20000.00 50000.00");
  const cab = await prisma.branch.create({ data: { code: "UJI5", name: "Cabang uji" } });
  const lain = await prisma.branch.create({ data: { code: "UJI5B", name: "Cabang uji lain" } });
  const gd = await prisma.warehouse.create({ data: { code: "UJI5-GD", name: "Gudang uji", branchId: cab.id } });
  const gdLain = await prisma.warehouse.create({ data: { code: "UJI5-GL", name: "Gudang lain", branchId: lain.id } });
  const role = await prisma.role.create({ data: { name: "UJI5-kasir", permissions: [] } });
  const u1 = await prisma.user.create({ data: { username: "uji5a", passwordHash: "-", roleId: role.id } });
  const u2 = await prisma.user.create({ data: { username: "uji5b", passwordHash: "-", roleId: role.id } });
  const unit = await prisma.unit.create({ data: { name: "UJI5-pcs" } });
  const akun: Record<string, number> = {};
  for (const k of [
    "KSR_TUNAI",
    "KSR_POT",
    "KSR_PAJAK",
    "KSR_KOMISI",
    "ITEM_PERS",
    "ITEM_HPP",
    "ITEM_JUAL",
    "ITEM_JASA",
    "BANK",
    "EMONEY",
  ]) {
    akun[k] = (await prisma.account.create({ data: { code: `UJI5-${k}`, name: k, type: "ASSET" } })).id;
    if (!["BANK", "EMONEY"].includes(k))
      await prisma.accountMapping.create({ data: { branchId: cab.id, key: k, accountId: akun[k] } });
  }
  const bank = await prisma.bank.create({ data: { name: "UJI5-bank", debitAccountId: akun.BANK } });
  const em = await prisma.eMoneyProduct.create({ data: { name: "UJI5-em", accountId: akun.EMONEY } });
  const sales: number[] = [];
  const sistem = [
    { commissionSystem: "INVOICE_TOTAL", commissionRate: "1" },
    { commissionSystem: "SALE_PRICE", commissionRate: "2" },
    { commissionSystem: "SALE_PRICE", commissionByAmount: true, commissionAmount: "200" },
    { commissionSystem: "NONE" },
  ] as const;
  for (const [i, s] of sistem.entries())
    sales.push(
      (
        await prisma.salesperson.create({
          data: { code: `UJI5-S${i}`, name: `S${i}`, ...s },
        })
      ).id,
    );

  const mk = async (code: string, type: "GOODS" | "SERVICE" | "ASSEMBLY", price: string, costPrice = "0") => {
    const it = await prisma.item.create({
      data: {
        code: `UJI5-${code}`,
        name: code,
        type,
        costPrice,
        units: { create: { unitId: unit.id, conversion: "1", prices: { create: { price } } } },
      },
      include: { units: true },
    });
    return { id: it.id, unit: it.units[0].id };
  };
  const A = await mk("A", "GOODS", "10000", "700");
  const B = await mk("B", "GOODS", "2500", "500");
  const J = await mk("J", "SERVICE", "15000");
  const R = await mk("R", "ASSEMBLY", "30000");
  await prisma.assemblyPart.createMany({
    data: [
      { assemblyId: R.id, componentId: A.id, qty: "2" },
      { assemblyId: R.id, componentId: B.id, qty: "1" },
    ],
  });
  const kosong = await mk("RK", "ASSEMBLY", "1000");
  const ref = { id: cab.id, code: cab.code, timezone: cab.timezone };
  const masuk = (refNo: string, itemId: number, qty: string, unitCost: string) =>
    prisma.$transaction((tx) =>
      postStockIn(tx, {
        branch: ref,
        refType: "UJI5",
        refNo,
        date: new Date(),
        lines: [{ itemId, warehouseId: gd.id, qty, unitCost }],
      }),
    );
  await masuk("A1", A.id, "10", "6000");
  await masuk("A2", A.id, "100", "7000");
  await masuk("B1", B.id, "100", "1000");

  type Bayar = { method: string; amount: string; bankId?: number; eMoneyId?: number };
  type Opsi = {
    key?: string;
    user?: number;
    warehouseId?: number;
    discount?: string;
    canDiscount?: boolean;
    sales?: number[];
    taxMode?: "EXCLUDE" | "INCLUDE";
    baris?: object;
  };
  const jual = (lines: { unit: number; qty: string }[], total: string, payments: Bayar[], o: Opsi = {}) =>
    prisma.$transaction(
      (tx) =>
        postSale(
          tx,
          {
            branch: ref,
            userId: o.user ?? u1.id,
            canDiscount: o.canDiscount ?? false,
            taxMode: o.taxMode,
            taxRate: o.taxMode ? "11" : undefined,
          },
          parseSale({
            clientKey: o.key ?? randomUUID(),
            warehouseId: o.warehouseId ?? gd.id,
            discount: o.discount,
            sales: o.sales,
            expectedTotal: total,
            payments,
            lines: lines.map((l) => ({ itemUnitId: l.unit, qty: l.qty, ...o.baris })),
          }),
        ),
      { timeout: 30_000, maxWait: 20_000 },
    );
  const tunai = (amount: string): Bayar[] => [{ method: "CASH", amount }];
  const jurnal = async (no: string) => {
    const j = await prisma.journal.findFirst({
      where: { refType: "POS_SALE", refNo: no },
      include: { lines: { include: { account: true } } },
    });
    return j
      ? j.lines
          .map((l) => `${l.account.code.slice(5)} ${l.debit.sub(l.credit).toFixed(0)}`)
          .sort()
          .join(", ")
      : "tidak ada";
  };
  const isiDb = async () =>
    [
      await prisma.document.count({ where: { branchId: cab.id } }),
      await prisma.payment.count({ where: { branchId: cab.id } }),
      await prisma.journal.count({ where: { branchId: cab.id } }),
      await prisma.stockMovement.count({ where: { refType: "POS_SALE", item: { code: { startsWith: "UJI5" } } } }),
    ].join("/");
  const stok = async (id: number) =>
    (await prisma.stockBalance.findFirstOrThrow({ where: { itemId: id, warehouseId: gd.id } })).qty.toFixed(0);

  await tolak("tanpa shift", () => jual([{ unit: A.unit, qty: "1" }], "10000", tunai("10000")), "Belum ada shift");
  for (const userId of [u1.id, u2.id])
    await prisma.$transaction((tx) => openShift(tx, { branchId: cab.id, userId, openingCash: new D("100000") }));

  // ---- 1. tunai + QRIS, FIFO melewati dua lapisan, 4 sales
  const n1 = await jual(
    [{ unit: A.unit, qty: "12" }],
    "120000",
    [{ method: "QRIS", amount: "50000", bankId: bank.id }, ...tunai("100000")],
    { sales },
  );
  cek("total / kembalian", `${n1.total.toFixed(0)}/${n1.change.toFixed(0)}`, "120000/30000");
  const alok = await prisma.paymentAllocation.aggregate({
    where: { documentId: n1.documentId },
    _sum: { amount: true },
  });
  cek("tunai + QRIS: jumlah alokasi = total", alok._sum.amount!.toFixed(0), "120000");
  cek(
    "jurnal",
    await jurnal(n1.number),
    "BANK 50000, ITEM_HPP 74000, ITEM_JUAL -120000, ITEM_PERS -74000, KSR_TUNAI 70000",
  );
  const b1 = await prisma.documentLine.findFirstOrThrow({ where: { documentId: n1.documentId } });
  cek("HPP baris (10 x 6000 + 2 x 7000)", b1.cost.toFixed(0), "74000");
  const k1 = await prisma.documentSales.findMany({
    where: { documentId: n1.documentId },
    orderBy: { position: "asc" },
  });
  cek(
    "4 sales dan komisi",
    k1.map((k) => `${k.position}:${k.commission.toFixed(0)}`).join(" "),
    "1:1200 2:2400 3:2400 4:0",
  );
  cek("nomor nota", n1.number.startsWith("0001/KSR/UJI5/"), true);

  // ---- 2. klik ganda
  const key = randomUUID();
  const sebelum = await isiDb();
  const ganda = await Promise.all(
    [1, 2, 3, 4, 5].map(() => jual([{ unit: B.unit, qty: "2" }], "5000", tunai("10000"), { key })),
  );
  cek("5 klik bersamaan: nomor sama", new Set(ganda.map((g) => g.number)).size, 1);
  cek("5 klik: hanya satu yang menyimpan", ganda.filter((g) => !g.alreadyPosted).length, 1);
  cek("5 klik: kembalian sama", [...new Set(ganda.map((g) => g.change.toFixed(0)))].join(), "5000");
  cek(
    "5 klik: dokumen/bayar/jurnal/stok bertambah satu",
    await isiDb(),
    sebelum
      .split("/")
      .map((x) => Number(x) + 1)
      .join("/"),
  );
  await tolak(
    "kunci sama, isi keranjang berbeda",
    () => jual([{ unit: B.unit, qty: "3" }], "7500", tunai("7500"), { key }),
    "sudah tersimpan sebagai nota",
  );
  await tolak(
    "kunci dipakai kasir lain",
    () => jual([{ unit: B.unit, qty: "2" }], "5000", tunai("10000"), { key, user: u2.id }),
    "kasir lain",
  );

  // ---- 3. dua kasir menjual item yang sama bersamaan
  const stokA = Number(await stok(A.id));
  const ramai = await Promise.allSettled(
    Array.from({ length: 12 }, (_, i) =>
      jual(
        i % 2
          ? [
              { unit: A.unit, qty: "1" },
              { unit: B.unit, qty: "1" },
            ]
          : [
              { unit: B.unit, qty: "1" },
              { unit: A.unit, qty: "1" },
            ],
        "12500",
        tunai("12500"),
        { user: i % 2 ? u1.id : u2.id },
      ),
    ),
  );
  for (const r of ramai) if (r.status === "rejected") console.log("   ", String(r.reason));
  cek("12 nota serentak: semua berhasil", ramai.filter((r) => r.status === "fulfilled").length, 12);
  cek(
    "12 nota serentak: nomor berbeda",
    new Set(ramai.map((r) => (r.status === "fulfilled" ? r.value.number : ""))).size,
    12,
  );
  cek("12 nota serentak: stok", await stok(A.id), stokA - 12);

  // ---- 4. harga palsu
  await tolak(
    "total palsu",
    () => jual([{ unit: A.unit, qty: "1" }], "1", tunai("1")),
    "Total berubah menjadi 10000.00",
  );
  const palsu = await jual([{ unit: A.unit, qty: "1" }], "10000", tunai("10000"), {
    baris: { price: "1", total: "1", cost: "0" },
  });
  const bp = await prisma.documentLine.findFirstOrThrow({ where: { documentId: palsu.documentId } });
  cek(
    "harga palsu diabaikan",
    `${bp.price.toFixed(0)}/${bp.total.toFixed(0)}/${bp.cost.toFixed(0)}`,
    "10000/10000/7000",
  );

  // ---- 5. rakitan dan jasa
  const r1 = await jual([{ unit: R.unit, qty: "2" }], "60000", [
    { method: "EMONEY", amount: "60000", eMoneyId: em.id },
  ]);
  cek("rakitan: jurnal", await jurnal(r1.number), "EMONEY 60000, ITEM_HPP 30000, ITEM_JUAL -60000, ITEM_PERS -30000");
  const kom = await prisma.documentLineComponent.findMany({
    where: { documentLine: { documentId: r1.documentId } },
    orderBy: { componentId: "asc" },
  });
  cek("rakitan: komponen", kom.map((k) => `${k.qty.toFixed(0)}@${k.cost.toFixed(0)}`).join(" "), "4@28000 2@2000");
  await tolak(
    "rakitan tanpa komponen",
    () => jual([{ unit: kosong.unit, qty: "1" }], "1000", tunai("1000")),
    "belum punya komponen",
  );
  const j1 = await jual([{ unit: J.unit, qty: "1" }], "15000", tunai("15000"));
  cek("jasa saja: jurnal", await jurnal(j1.number), "ITEM_JASA -15000, KSR_TUNAI 15000");
  cek(
    "jasa saja: tanpa pergerakan stok",
    await prisma.stockMovement.count({ where: { refType: "POS_SALE", refNo: j1.number } }),
    0,
  );

  // ---- 6. diskon nota dan pajak
  const d1 = await jual([{ unit: J.unit, qty: "2" }], "27000", tunai("27000"), { discount: "10", canDiscount: true });
  cek("diskon nota: jurnal", await jurnal(d1.number), "ITEM_JASA -30000, KSR_POT 3000, KSR_TUNAI 27000");
  const p1 = await jual([{ unit: J.unit, qty: "1" }], "16650", tunai("20000"), { taxMode: "EXCLUDE" });
  cek("pajak di luar: jurnal", await jurnal(p1.number), "ITEM_JASA -15000, KSR_PAJAK -1650, KSR_TUNAI 16650");
  const p2 = await jual([{ unit: J.unit, qty: "1" }], "15000", tunai("15000"), { taxMode: "INCLUDE" });
  cek("pajak termasuk: jurnal", await jurnal(p2.number), "ITEM_JASA -13514, KSR_PAJAK -1486, KSR_TUNAI 15000");
  cek(
    "bagi sisa pembulatan",
    allocate(new D("100"), [new D(1), new D(1), new D(1)])
      .map((x) => x.toFixed(2))
      .join(" "),
    "33.34 33.33 33.33",
  );
  const g1 = await jual([{ unit: J.unit, qty: "1" }], "0", [], { discount: "100", canDiscount: true });
  cek(
    "diskon 100%: tanpa pembayaran",
    await prisma.paymentAllocation.count({ where: { documentId: g1.documentId } }),
    0,
  );

  // ---- 7. stok minus boleh, dengan peringatan
  const sisaB = Number(await stok(B.id));
  const m1 = await jual(
    [{ unit: B.unit, qty: String(sisaB + 3) }],
    String((sisaB + 3) * 2500),
    tunai(String((sisaB + 3) * 2500)),
  );
  cek(
    "stok minus boleh",
    `${await stok(B.id)} ${m1.shortages.map((s) => `${s.code} ${s.qty.toFixed(0)}`).join()}`,
    "-3 UJI5-B 3",
  );

  // ---- 7a. struk dan pengaturan kasir
  const struk = (id: number, userId?: number, b: { id: number; name: string; timezone: string } = cab) =>
    loadReceipt(prisma, b, id, userId);
  const strukA = (await struk(n1.documentId))!;
  cek(
    "struk: tunai menampilkan uang diterima",
    `${strukA.payments
      .map((p) => `${p.label} ${p.amount}`)
      .sort()
      .join(", ")} kembali ${strukA.change}`,
    "QRIS UJI5-bank 50000.00, Tunai 100000.00 kembali 30000.00",
  );
  cek("struk: 4 sales berurutan", strukA.sales.join(), "S0,S1,S2,S3");
  const strukB = (await struk(p1.documentId))!;
  cek(
    "struk: pajak di luar, tanpa diskon",
    `${strukB.subtotal} ${strukB.discount} ${strukB.tax} ${strukB.total} ${strukB.taxRate}`,
    "15000.00 0.00 1650.00 16650.00 11",
  );
  const strukC = (await struk(p2.documentId))!;
  cek(
    "struk: pajak termasuk, tanpa diskon",
    `${strukC.subtotal} ${strukC.discount} ${strukC.tax} ${strukC.total}`,
    "15000.00 0.00 1486.49 15000.00",
  );
  cek(
    "struk: kasir lain dan cabang lain ditolak",
    `${await struk(n1.documentId, u2.id)} ${await struk(n1.documentId, undefined, lain)}`,
    "null null",
  );
  const isian = {
    paper: "80",
    copies: "2",
    autoPrint: "on",
    header: "a\r\nb",
    footer: "",
    taxMode: "EXCLUDE",
    taxRate: "11",
  };
  cek(
    "pengaturan bawaan",
    JSON.stringify(Object.values(await readPosSettings(prisma, cab.id)).slice(0, 4)),
    "[58,1,true,false]",
  );
  await savePosSettings(prisma, cab.id, parsePosSettings(isian));
  const set = await readPosSettings(prisma, cab.id);
  cek(
    "pengaturan tersimpan",
    `${set.paper} ${set.copies} ${set.autoPrint} ${set.showSales} ${set.taxMode} ${set.taxRate} ${set.header.length}`,
    "80 2 true false EXCLUDE 11 3",
  );
  cek(
    "pengaturan lama tanpa isian baru",
    await (async () => {
      const s = parsePosSettings({ ...DEFAULT_POS_SETTINGS, paper: 80 });
      return `${s.displayOn} ${s.logo} ${s.logoWidth} ${s.roundingLabel}`;
    })(),
    "true false 25 Pembulatan",
  );
  cek("logo struk dimatikan", await receiptLogo(prisma, cab.id, { logo: false }), null);
  cek("logo struk belum diunggah", await receiptLogo(prisma, cab.id, { logo: true }), null);
  cek("netTotal semua nota = total - pajak", (await netTidakCocok(cab.id)).join("; "), "");
  cek("pengaturan per cabang", (await readPosSettings(prisma, lain.id)).taxMode, "NONE");
  await tolak("pajak tanpa akun pajak", () => savePosSettings(prisma, lain.id, parsePosSettings(isian)), "Akun pajak");
  for (const [k, v, pesan] of [
    ["taxRate", "0", "Tarif"],
    ["taxRate", "101", "Tarif"],
    ["taxRate", "x", "Tarif"],
    ["paper", "70", "58 atau 80"],
    ["copies", "9", "1 sampai 3"],
    ["taxMode", "X", "pajak"],
    ["footer", "1\n2\n3\n4\n5\n6", "5 baris"],
    ["feed", "99", "0 sampai 15"],
    ["logoWidth", "5", "10 sampai 70"],
    ["roundingLabel", "x".repeat(21), "20 huruf"],
    ["displayText1", "a\nb", "satu baris"],
  ]) {
    await tolak(`pengaturan ${k}=${JSON.stringify(v)}`, async () => parsePosSettings({ ...isian, [k]: v }), pesan);
  }

  // ---- 7b. tahan, lanjutkan, bayar
  const tahanKey = randomUUID();
  const tahan = (key: string, qty: string, o: { user?: number; discount?: string; canDiscount?: boolean } = {}) =>
    prisma.$transaction((tx) =>
      holdSale(
        tx,
        { branch: ref, userId: o.user ?? u1.id, canDiscount: o.canDiscount ?? false },
        parseHold({
          clientKey: key,
          warehouseId: gd.id,
          sales: [sales[1], sales[0]],
          note: "Meja 4",
          lines: [
            { itemUnitId: A.unit, qty, discount: o.discount },
            { itemUnitId: J.unit, qty: "1" },
          ],
        }),
      ),
    );
  const [dok0, bayar0, jur0, gerak0] = (await isiDb()).split("/");
  const nomor0 = (await prisma.numberSequence.findFirstOrThrow({ where: { branchId: cab.id, code: "KSR" } })).lastNo;
  const h1 = await tahan(tahanKey, "1");
  const h2 = await tahan(tahanKey, "3", { discount: "10", canDiscount: true });
  cek("tahan dua kali: dokumen sama", h1.id === h2.id, true);
  cek("tahan: hanya dokumen bertambah", await isiDb(), [Number(dok0) + 1, bayar0, jur0, gerak0].join("/"));
  cek(
    "tahan: nomor KSR tidak terpakai",
    (await prisma.numberSequence.findFirstOrThrow({ where: { branchId: cab.id, code: "KSR" } })).lastNo,
    nomor0,
  );
  cek(
    "daftar ditahan",
    (await listHeld(prisma, cab.id, u1.id)).map((x) => `${x.note} ${x.total} ${x.items}`).join(),
    "Meja 4 42000.00 3 A, 1 J",
  );
  cek(
    "kasir lain tidak melihat",
    `${(await listHeld(prisma, cab.id, u2.id)).length} ${await loadHeld(prisma, cab.id, u2.id, h1.id)}`,
    "0 null",
  );
  const isi = (await loadHeld(prisma, cab.id, u1.id, h1.id))!;
  cek(
    "lanjutkan: isi kembali tanpa diskon",
    `${isi.rows.map((r) => r.qty).join(" ")} ${isi.sales.map((s) => s.name).join()} ${JSON.stringify(isi).includes("discount")}`,
    "3 1 S1,S0 false",
  );
  await tolak(
    "kasir lain menghapus",
    () => prisma.$transaction((tx) => removeHeld(tx, cab.id, u2.id, h1.id)),
    "tidak ditemukan",
  );
  await tolak(
    "tutup shift saat ada yang ditahan",
    () =>
      prisma.$transaction((tx) =>
        closeShift(tx, { branchId: cab.id, userId: u1.id, closingCash: new D(0), note: null }),
      ),
    "ditahan",
  );
  const lunas = await jual([{ unit: A.unit, qty: "2" }], "20000", tunai("20000"), { key: tahanKey });
  cek(
    "bayar yang ditahan: dokumen sama, jadi nota",
    `${lunas.documentId === h1.id} ${lunas.number.includes("/KSR/")} ${await prisma.documentLine.count({ where: { documentId: h1.id } })}`,
    "true true 1",
  );
  cek("daftar ditahan kosong", (await listHeld(prisma, cab.id, u1.id)).length, 0);
  await tolak("menahan nota yang sudah dibayar", () => tahan(tahanKey, "1"), "sudah menjadi nota");
  await tolak(
    "menghapus nota yang sudah dibayar",
    () => prisma.$transaction((tx) => removeHeld(tx, cab.id, u1.id, h1.id)),
    "tidak ditemukan",
  );
  const h3 = await tahan(randomUUID(), "1");
  await prisma.$transaction((tx) => removeHeld(tx, cab.id, u1.id, h3.id));
  cek("hapus yang ditahan", await prisma.document.count({ where: { id: h3.id } }), 0);

  // ---- 7c. batalkan nota
  const batal = (id: number, userId = u1.id, b = ref) =>
    prisma.$transaction((tx) => voidSale(tx, { branch: b, userId }, { id, reason: "salah barang" }), {
      timeout: 30_000,
      maxWait: 20_000,
    });
  const kas = async (userId: number) =>
    (
      await shiftSummary(
        prisma,
        (await prisma.cashierShift.findFirstOrThrow({ where: { branchId: cab.id, userId, closedAt: null } })).id,
      )
    ).expectedCash;
  const saldoAkun = async () =>
    (
      await prisma.journalLine.groupBy({
        by: ["accountId"],
        where: { journal: { branchId: cab.id } },
        _sum: { debit: true, credit: true },
        orderBy: { accountId: "asc" },
      })
    )
      .map((x) => x._sum.debit!.sub(x._sum.credit!).toFixed(2))
      .join();
  const nilaiStok = async () =>
    (await prisma.stockLayer.findMany({ where: { item: { code: { startsWith: "UJI5" } } } }))
      .reduce((s, l) => s.add(l.qtyRemaining.mul(l.unitCost)), new D(0))
      .toFixed(2);
  const foto = async () =>
    `stok ${await stok(A.id)}/${await stok(B.id)} nilai ${await nilaiStok()} akun ${await saldoAkun()}`;

  await masuk("A9", A.id, "50", "8000"); // pastikan stok cukup, agar lapisan asal terlihat kembali
  await masuk("B9", B.id, "50", "1100");
  const awal = await foto();
  const [kas1, kas2] = [await kas(u1.id), await kas(u2.id)];
  const v1 = await jual(
    [
      { unit: A.unit, qty: "3" },
      { unit: R.unit, qty: "2" },
      { unit: J.unit, qty: "1" },
    ],
    "94500",
    [{ method: "QRIS", amount: "20000", bankId: bank.id }, ...tunai("100000")],
    { discount: "10", canDiscount: true, sales },
  );
  cek("sebelum batal: kas kasir bertambah", (await kas(u1.id)).sub(kas1).toFixed(0), "74500");
  await tolak(
    "batal dari cabang lain",
    () => batal(v1.documentId, u1.id, { id: lain.id, code: lain.code, timezone: lain.timezone }),
    "tidak ditemukan",
  );
  // dibatalkan orang lain: uang keluar dari laci pembatal, bukan laci kasir asal
  const hasilBatal = await batal(v1.documentId, u2.id);
  cek("batal: tunai kembali", `${hasilBatal.cashBack.toFixed(0)} ${hasilBatal.alreadyVoided}`, "74500 false");
  cek("batal: stok, nilai persediaan, dan semua akun kembali seperti semula", await foto(), awal);
  cek(
    "batal: kas keluar dari laci pembatal",
    `${(await kas(u1.id)).sub(kas1).toFixed(0)} ${(await kas(u2.id)).sub(kas2).toFixed(0)}`,
    "74500 -74500",
  );
  const dv = await prisma.document.findUniqueOrThrow({ where: { id: v1.documentId } });
  cek(
    "batal: tercatat siapa dan alasannya",
    `${dv.status} ${dv.voidedById === u2.id} ${dv.voidedAt !== null} ${dv.voidReason}`,
    "VOID true true salah barang",
  );
  const jejak = await isiDb();
  cek(
    "batal lagi: tidak ada yang berubah",
    `${(await batal(v1.documentId, u2.id)).alreadyVoided} ${await isiDb()} ${await foto()}`,
    `true ${jejak} ${awal}`,
  );
  const sv = (await struk(v1.documentId))!;
  cek("struk nota batal", `${sv.voided} ${sv.payments.length} ${sv.change}`, "true 2 25500.00");

  const v2 = await jual([{ unit: A.unit, qty: "1" }], "10000", tunai("10000"));
  const dua = await Promise.all([batal(v2.documentId), batal(v2.documentId)]);
  cek(
    "batal bersamaan: hanya satu yang diproses",
    dua
      .map((x) => x.alreadyVoided)
      .sort()
      .join(),
    "false,true",
  );
  cek(
    "batal bersamaan: satu pengembalian",
    await prisma.payment.count({ where: { direction: "OUT", allocations: { some: { documentId: v2.documentId } } } }),
    1,
  );

  const v3 = await jual([{ unit: J.unit, qty: "1" }], "15000", [{ method: "QRIS", amount: "15000", bankId: bank.id }]);
  const u3 = await prisma.user.create({ data: { username: "uji5c", passwordHash: "-", roleId: role.id } });
  await batal(v3.documentId, u3.id);
  cek(
    "nota jasa nontunai batal tanpa shift",
    (await prisma.document.findUniqueOrThrow({ where: { id: v3.documentId } })).status,
    "VOID",
  );
  const v4 = await jual([{ unit: A.unit, qty: "1" }], "10000", tunai("10000"));
  const sebelumTolak = `${await isiDb()} ${await foto()}`;
  await tolak("nota tunai, pembatal tanpa shift", () => batal(v4.documentId, u3.id), "membuka shift");
  await prisma.$transaction((tx) => openShift(tx, { branchId: cab.id, userId: u3.id, openingCash: new D("9999") }));
  await tolak("laci pembatal tidak cukup", () => batal(v4.documentId, u3.id), "hanya 9999.00");
  cek("penolakan tidak mengubah apa pun", `${await isiDb()} ${await foto()}`, sebelumTolak);

  // stok sempat minus: barang kembali tanpa menyisakan selisih antara saldo dan lapisan
  const semua = await stok(B.id);
  const v5 = await jual(
    [{ unit: B.unit, qty: String(Number(semua) + 5) }],
    String((Number(semua) + 5) * 2500),
    tunai(String((Number(semua) + 5) * 2500)),
  );
  await batal(v5.documentId);
  cek(
    "batal nota yang membuat stok minus",
    `${await stok(B.id)} ${JSON.stringify(await verifyLayers(prisma, [A.id, B.id]))}`,
    `${semua} []`,
  );
  const h4 = await tahan(randomUUID(), "1");
  await tolak("transaksi ditahan tidak bisa dibatalkan", () => batal(h4.id), "belum dibayar");
  await prisma.$transaction((tx) => removeHeld(tx, cab.id, u1.id, h4.id));
  await tolak("alasan kosong", () => readReason("  "), "wajib diisi");

  // ---- 8. penolakan tidak meninggalkan apa pun
  const tetap = await isiDb();
  const satu = [{ unit: A.unit, qty: "1" }];
  await tolak("bayar kurang", () => jual(satu, "10000", tunai("9999")), "kurang 1.00");
  await tolak("tanpa pembayaran", () => jual(satu, "10000", []), "kurang 10000.00");
  await tolak(
    "QRIS melebihi total",
    () => jual(satu, "10000", [{ method: "QRIS", amount: "10001", bankId: bank.id }]),
    "melebihi total",
  );
  await tolak(
    "QRIS pas + tunai",
    () => jual(satu, "10000", [{ method: "QRIS", amount: "10000", bankId: bank.id }, ...tunai("5000")]),
    "sudah lunas",
  );
  await tolak("tunai dua baris", () => jual(satu, "10000", [...tunai("5000"), ...tunai("5000")]), "satu baris");
  await tolak(
    "deposit belum didukung",
    () => jual(satu, "10000", [{ method: "DEPOSIT", amount: "10000" }]),
    "tidak dikenal",
  );
  await tolak("QRIS tanpa bank", () => jual(satu, "10000", [{ method: "QRIS", amount: "10000" }]), "pilih bank");
  await tolak(
    "gudang cabang lain",
    () => jual(satu, "10000", tunai("10000"), { warehouseId: gdLain.id }),
    "bukan milik cabang",
  );
  await tolak("5 sales", () => jual(satu, "10000", tunai("10000"), { sales: [...sales, 1] }), "Maksimal 4");
  await tolak(
    "sales ganda",
    () => jual(satu, "10000", tunai("10000"), { sales: [sales[0], sales[0]] }),
    "lebih dari sekali",
  );
  await tolak(
    "diskon dari kasir",
    () => jual(satu, "9000", tunai("9000"), { discount: "10" }),
    "tidak bisa diisi di kasir",
  );
  await tolak("diskon saat menahan", () => tahan(randomUUID(), "1", { discount: "10" }), "tidak bisa diisi di kasir");
  await tolak("kunci tidak sah", () => jual(satu, "10000", tunai("10000"), { key: "x" }), "Kunci transaksi");
  // gagal di langkah terakhir (jurnal): dokumen, stok, dan pembayaran ikut batal
  await prisma.accountMapping.delete({ where: { branchId_key: { branchId: cab.id, key: "ITEM_JUAL" } } });
  const stokTetap = await stok(A.id);
  await tolak("perkiraan belum diatur", () => jual(satu, "10000", tunai("10000")), "ITEM_JUAL");
  cek("tidak ada yang tersimpan", `${await isiDb()} ${await stok(A.id)}`, `${tetap} ${stokTetap}`);

  // ---- 9. konsistensi dan tutup shift
  cek("saldo = jumlah movement", JSON.stringify(await verifyBalances(prisma, [A.id, B.id])), "[]");
  cek("sisa lapisan = saldo", JSON.stringify(await verifyLayers(prisma, [A.id, B.id])), "[]");
  const akunTunai = await prisma.journalLine.aggregate({
    where: { accountId: akun.KSR_TUNAI, journal: { refType: { not: { contains: "_KOMISI" } } } },
    _sum: { debit: true, credit: true },
  });
  const komisi = await prisma.journalLine.findMany({
    where: { journal: { branchId: cab.id, refType: "POS_SALE_KOMISI", refNo: n1.number } },
    include: { account: true },
    orderBy: { id: "asc" },
  });
  // 1% + 2% dari 120.000 dan 200 x 12; laci shift tidak ikut berkurang
  cek(
    "komisi dijurnal sendiri: beban dan kas",
    komisi.map((l) => `${l.account.code.slice(5)} ${l.debit.sub(l.credit).toFixed(0)}`).join(", "),
    "KSR_KOMISI 6000, KSR_TUNAI -6000",
  );
  const shifts = await prisma.cashierShift.findMany({ where: { branchId: cab.id } });
  let laci = new D(0);
  for (const s of shifts) laci = laci.add((await shiftSummary(prisma, s.id)).cashSales);
  cek(
    "tunai semua shift = akun kas di jurnal",
    laci.toFixed(2),
    akunTunai._sum.debit!.sub(akunTunai._sum.credit!).toFixed(2),
  );
  const s1 = await shiftSummary(prisma, shifts.find((s) => s.userId === u1.id)!.id);
  const t = await prisma.$transaction((tx) =>
    closeShift(tx, { branchId: cab.id, userId: u1.id, closingCash: s1.expectedCash.sub(500), note: null }),
  );
  cek("selisih tutup shift", t.difference.toFixed(0), "-500");
  await tolak(
    "jual setelah tutup",
    () => jual([{ unit: J.unit, qty: "1" }], "15000", tunai("15000")),
    "Belum ada shift",
  );

  await bersihkan();
  console.log("Data uji dihapus.");
  console.log(gagal === 0 ? "SEMUA LULUS" : `${gagal} GAGAL`);
  process.exitCode = gagal === 0 ? 0 : 1;
}

main()
  .catch(async (e) => {
    console.error(e);
    await bersihkan().catch((x) => console.error(x));
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
