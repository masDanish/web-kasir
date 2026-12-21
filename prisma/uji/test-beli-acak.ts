// Uji gabungan acak, Modul 6 Tugas 6: pesanan, DP, faktur, retur, pembatalan, dan penjualan kasir berjalan campur aduk,
// sebagian bersamaan. Yang diperiksa adalah kecocokan antara dokumen, stok, dan buku besar. Cabang uji UJI7, dihapus otomatis.
//   npx tsx prisma/uji/test-beli-acak.ts [jumlah langkah] [benih]
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { Prisma } from "../../src/generated/prisma/client";
import { JournalError } from "../../src/lib/accounting/journal";
import { localDate } from "../../src/lib/core/dates";
import { PosError } from "../../src/lib/pos/pos-pricing";
import { parseSale, postSale } from "../../src/lib/pos/pos-sale";
import { voidSale } from "../../src/lib/pos/pos-void";
import { prisma } from "../../src/lib/core/prisma";
import { openBills } from "../../src/lib/accounting/settlement";
import {
  parseDraft,
  parseMoneyInput,
  priceDraft,
  PurchaseError,
  type PurchaseCtx,
} from "../../src/lib/purchase/purchase";
import { payableOf, postInvoice, saveInvoice, voidInvoice } from "../../src/lib/purchase/purchase-invoice";
import {
  closeOrder,
  depositOf,
  moveDeposit,
  orderState,
  postOrder,
  saveOrder,
  voidOrder,
} from "../../src/lib/purchase/purchase-order";
import {
  loadReturnable,
  parseFreeReturn,
  parseReturn,
  postFreeReturn,
  postReturn,
  quoteReturn,
  voidReturn,
} from "../../src/lib/purchase/purchase-return";
import { openShift } from "../../src/lib/pos/shift";
import { StockError, verifyBalances, verifyLayers } from "../../src/lib/stock/stock";
import { duaBulan, konteks, laporanBeliTidakCocok, tagihanTidakCocok } from "./periksa-laporan";
import { netTidakCocok } from "./periksa-net";

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;
type Tx = Prisma.TransactionClient;
const LANGKAH = Number(process.argv[2] ?? 240);
const BENIH = Number(process.argv[3] ?? 20261212);
let gagal = 0;
function cek(nama: string, hasil: unknown, harapan: unknown) {
  const ok = String(hasil) === String(harapan);
  if (!ok) gagal++;
  console.log(`${ok ? "OK   " : "GAGAL"} ${nama}: ${hasil}${ok ? "" : ` (seharusnya ${harapan})`}`);
}
let s = BENIH;
const acak = () => {
  s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const bulat = (a: number, b: number) => a + Math.floor(acak() * (b - a + 1));
const pilih = <T>(x: readonly T[]): T => x[Math.floor(acak() * x.length)];

async function bersihkan() {
  const branch = { code: "UJI7" };
  const item = { code: { startsWith: "UJI7" } };
  const document = { branch };
  await prisma.depositUsage.deleteMany({ where: { orderDocument: { branch } } });
  await prisma.returnOffset.deleteMany({ where: { returnDocument: { branch } } });
  await prisma.paymentAllocation.deleteMany({ where: { payment: { branch } } });
  await prisma.payment.deleteMany({ where: { branch } });
  await prisma.documentLine.deleteMany({ where: { document } });
  await prisma.document.deleteMany({ where: { branch } });
  await prisma.cashDrawerEntry.deleteMany({ where: { shift: { branch } } });
  await prisma.cashierShift.deleteMany({ where: { branch } });
  await prisma.journalLine.deleteMany({ where: { journal: { branch } } });
  await prisma.journal.deleteMany({ where: { branch, reversesId: { not: null } } });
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
  await prisma.itemPrice.deleteMany({ where: { itemUnit: { item } } });
  await prisma.itemUnit.deleteMany({ where: { item } });
  await prisma.item.deleteMany({ where: item });
  await prisma.unit.deleteMany({ where: { name: { startsWith: "UJI7" } } });
  await prisma.supplier.deleteMany({ where: { code: { startsWith: "UJI7" } } });
  await prisma.bank.deleteMany({ where: { name: { startsWith: "UJI7" } } });
  await prisma.accountMapping.deleteMany({ where: { branch } });
  await prisma.account.deleteMany({ where: { code: { startsWith: "UJI7" } } });
  await prisma.numberSequence.deleteMany({ where: { branch } });
  await prisma.warehouse.deleteMany({ where: { branch } });
  await prisma.user.deleteMany({ where: { username: "uji7a" } });
  await prisma.role.deleteMany({ where: { name: "UJI7" } });
  await prisma.branch.deleteMany({ where: branch });
}

async function main() {
  await bersihkan();
  const cab = await prisma.branch.create({ data: { code: "UJI7", name: "Cabang uji" } });
  const gudang: number[] = [];
  for (const k of ["1", "2"])
    gudang.push(
      (await prisma.warehouse.create({ data: { code: `UJI7-G${k}`, name: `Gudang ${k}`, branchId: cab.id } })).id,
    );
  const role = await prisma.role.create({ data: { name: "UJI7", permissions: [] } });
  const user = await prisma.user.create({ data: { username: "uji7a", passwordHash: "-", roleId: role.id } });
  const akun: Record<string, number> = {};
  const KUNCI = [
    "PO_KAS",
    "PO_DP",
    "BELI_TUNAI",
    "BELI_KREDIT",
    "BELI_PAJAK",
    "RB_TUNAI",
    "RB_PAJAK",
    "ITEM_PERS",
    "ITEM_HPP",
    "ITEM_JUAL",
    "ITEM_JASA",
    "ITEM_NONINVENTORY",
    "KSR_TUNAI",
    "KSR_POT",
    "KSR_PAJAK",
    "RB_BIAYA",
  ];
  for (const k of [...KUNCI, "BANK"]) {
    akun[k] = (await prisma.account.create({ data: { code: `UJI7-${k}`, name: k, type: "ASSET" } })).id;
    if (k !== "BANK") await prisma.accountMapping.create({ data: { branchId: cab.id, key: k, accountId: akun[k] } });
  }
  await prisma.accountMapping.create({ data: { branchId: cab.id, key: "RB_KREDIT", accountId: akun.BELI_KREDIT } });
  const bank = await prisma.bank.create({ data: { name: "UJI7-bank", debitAccountId: akun.BANK } });
  // akun pilihan per faktur (ikut iPOS 2026-12-21)
  for (const [k, isCashBank] of [
    ["KAS2", true],
    ["PAJAK2", false],
    ["BIAYA2", false],
  ] as const)
    akun[k] = (await prisma.account.create({ data: { code: `UJI7-${k}`, name: k, type: "ASSET", isCashBank } })).id;
  const supplier: number[] = [];
  for (const k of ["1", "2"])
    supplier.push(
      (await prisma.supplier.create({ data: { code: `UJI7-S${k}`, name: `Supplier ${k}`, creditDays: 14 } })).id,
    );
  const pcs = await prisma.unit.create({ data: { name: "UJI7-pcs" } });
  const dus = await prisma.unit.create({ data: { name: "UJI7-dus" } });
  const barang: { id: number; pcs: number; dus: number; isi: number }[] = [];
  for (const [k, isi, type] of [
    ["A", 12, "GOODS"],
    ["B", 24, "GOODS"],
    ["C", 7, "GOODS"],
    ["J", 2, "SERVICE"],
  ] as const) {
    const it = await prisma.item.create({
      data: {
        code: `UJI7-${k}`,
        name: k,
        type,
        costPrice: "900",
        units: {
          create: [
            { unitId: pcs.id, conversion: "1", prices: { create: { price: "5000" } } },
            { unitId: dus.id, conversion: isi },
          ],
        },
      },
      include: { units: { orderBy: { conversion: "asc" } } },
    });
    barang.push({ id: it.id, pcs: it.units[0].id, dus: it.units[1].id, isi });
  }
  const ref = { id: cab.id, code: cab.code, timezone: cab.timezone };
  const ctx: PurchaseCtx = { branch: ref, userId: user.id };
  const tx = <T>(fn: (t: Tx) => Promise<T>) => prisma.$transaction(fn, { timeout: 60_000, maxWait: 60_000 });
  await tx((t) => openShift(t, { branchId: cab.id, userId: user.id, openingCash: new D("0") }));
  const hariIni = localDate(new Date(), cab.timezone);

  const uang = (n: Dec) =>
    n.isZero()
      ? null
      : parseMoneyInput(
          pilih([0, 1])
            ? { method: "CASH", amount: n.toFixed(2), cashAccountId: pilih([0, 0, akun.KAS2]) }
            : { method: "TRANSFER", bankId: bank.id, amount: n.toFixed(2) },
          undefined,
          { cashAccount: true },
        );
  // hanya faktur: biaya terpisah, biaya ke akun sendiri, akun pajak sendiri
  const akunFaktur = () => ({
    accounts: {
      otherCostSeparate: acak() < 0.3,
      otherCostFromId: akun.KAS2,
      otherCostAccountId: pilih([null, null, akun.BIAYA2]),
      taxAccountId: pilih([null, null, akun.PAJAK2]),
    },
  });
  const pajak = () => {
    const taxMode = pilih(["NONE", "EXCLUDE", "INCLUDE"] as const);
    return { taxMode, taxRate: taxMode === "NONE" ? undefined : "11" };
  };
  const baris = () =>
    Array.from({ length: bulat(1, 4) }, () => {
      const b = pilih(barang);
      const besar = acak() < 0.4;
      return {
        itemUnitId: besar ? b.dus : b.pcs,
        qty: besar ? String(bulat(1, 4)) : String(bulat(1, 40)),
        price: `${bulat(0, 20) === 0 ? 0 : bulat(500, 90000)}.${pilih(["00", "33", "50"])}`,
        discount: pilih(["", "", "10", "10+5", "3.33"]),
        ...(acak() < 0.15 && { discount: "", discountPerUnit: "100.00" }),
      };
    });
  const kepala = () => ({
    supplierId: pilih(supplier),
    warehouseId: pilih(gudang),
    date: hariIni,
    discount: pilih(["", "", "5", "2.5+1"]),
    otherCost: pilih(["0", "0", "15000.00"]),
    ...pajak(),
    note: "",
  });
  const dokumen = (
    type: "PURCHASE_ORDER" | "PURCHASE" | "PURCHASE_RETURN" | "POS_SALE",
    status: "DRAFT" | "POSTED" = "POSTED",
  ) =>
    prisma.document.findMany({
      where: { branchId: cab.id, type, status },
      include: { lines: true },
      orderBy: { id: "asc" },
    });

  // tiap langkah memilih dokumen yang ada saat itu; penolakan aturan bisnis wajar, galat lain tidak
  const bayarFaktur = async (id: number, orderId: number | null) => {
    const { total } = await prisma.document.findUniqueOrThrow({ where: { id } });
    const sisaDp = orderId === null ? new D(0) : D.max((await depositOf(prisma, orderId)).balance, 0);
    const deposit = D.min(sisaDp, total)
      .mul(pilih([0, 0.5, 1]))
      .toDecimalPlaces(2);
    const bayar = total
      .sub(deposit)
      .mul(pilih([0, 0, 0.3, 1]))
      .toDecimalPlaces(2, D.ROUND_DOWN);
    await tx((t) => postInvoice(t, ctx, { id, deposit: deposit.toFixed(2), payment: uang(bayar) }));
  };
  const LANGKAHNYA: Record<string, () => Promise<unknown>> = {
    pesanan: async () => {
      const d = await tx((t) =>
        saveOrder(t, ctx, { id: null, clientKey: randomUUID(), input: parseDraft({ ...kepala(), lines: baris() }) }),
      );
      return tx((t) => postOrder(t, ctx, d.id));
    },
    dp: async () => {
      const o = pilih((await dokumen("PURCHASE_ORDER")).filter((x) => !x.closedAt));
      if (!o) return "lewat";
      const { balance } = await depositOf(prisma, o.id);
      const kind = balance.gt(0) && acak() < 0.35 ? "RETURN" : "PAY";
      const amount = (kind === "RETURN" ? balance : o.total).mul(pilih([0.2, 0.5, 1])).toDecimalPlaces(2, D.ROUND_DOWN);
      if (amount.isZero()) return "lewat";
      return tx((t) => moveDeposit(t, ctx, { id: o.id, kind, money: uang(amount)!, seenBalance: balance.toFixed(2) }));
    },
    terima: async () => {
      const o = pilih((await dokumen("PURCHASE_ORDER")).filter((x) => ["WAITING", "PARTIAL"].includes(orderState(x))));
      if (!o) return "lewat";
      const lines = o.lines
        .filter((l) => l.qty.gt(l.fulfilledQty))
        .map((l) => ({
          itemUnitId: l.itemUnitId,
          qty: String(bulat(1, l.qty.sub(l.fulfilledQty).toNumber())),
          price: l.price.toFixed(2),
          discount: l.discount ?? "",
          discountPerUnit: l.discountPerUnit?.toFixed(2) ?? null,
          sourceLineId: l.id,
        }));
      const d = await tx((t) =>
        saveInvoice(t, ctx, {
          id: null,
          clientKey: randomUUID(),
          orderId: o.id,
          dueDate: null,
          input: parseDraft({ ...kepala(), ...akunFaktur(), supplierId: o.supplierId, lines }),
        }),
      );
      return bayarFaktur(d.id, o.id);
    },
    langsung: async () => {
      const d = await tx((t) =>
        saveInvoice(t, ctx, {
          id: null,
          clientKey: randomUUID(),
          orderId: null,
          dueDate: null,
          input: parseDraft({ ...kepala(), ...akunFaktur(), lines: baris() }),
        }),
      );
      return bayarFaktur(d.id, null);
    },
    retur: async () => {
      const f = pilih(await dokumen("PURCHASE"));
      if (!f) return "lewat";
      const inv = await loadReturnable(prisma, cab.id, f.id);
      const lines = inv.lines
        .filter((l) => l.qty.gt(l.returnedQty) && acak() < 0.7)
        .map((l) => ({ sourceLineId: l.id, qty: String(bulat(1, l.qty.sub(l.returnedQty).toNumber())) }));
      if (lines.length === 0) return "lewat";
      const q = quoteReturn(inv, lines);
      return tx((t) =>
        postReturn(
          t,
          ctx,
          parseReturn({ clientKey: randomUUID(), invoiceId: f.id, warehouseId: f.warehouseId, lines, note: "" }),
          uang(q.refund),
        ),
      );
    },
    returBebas: async () => {
      const supplierId = pilih(supplier);
      const draft = { ...kepala(), ...akunFaktur(), supplierId, lines: baris().slice(0, 2) };
      const { total } = await priceDraft(prisma, ctx, parseDraft(draft));
      let left = total;
      const offsets: { documentId: number; amount: string }[] = [];
      for (const b of await openBills(prisma, "hutang", { branchId: cab.id, partyId: supplierId, take: 3 })) {
        const amount = D.min(left, b.balance)
          .mul(pilih([0, 0.5, 1]))
          .toDecimalPlaces(2, D.ROUND_DOWN);
        if (amount.isZero()) continue;
        offsets.push({ documentId: b.id, amount: amount.toFixed(2) });
        left = left.sub(amount);
      }
      return tx((t) =>
        postFreeReturn(t, ctx, parseFreeReturn({ ...draft, clientKey: randomUUID(), offsets }), uang(left)),
      );
    },
    jual: () => {
      const b = pilih(barang);
      const qty = bulat(1, 30);
      const total = String(qty * 5000);
      return tx((t) =>
        postSale(
          t,
          { branch: ref, userId: user.id, canDiscount: false },
          parseSale({
            clientKey: randomUUID(),
            warehouseId: pilih(gudang),
            expectedTotal: total,
            payments: [{ method: "CASH", amount: total }],
            lines: [{ itemUnitId: b.pcs, qty: String(qty) }],
          }),
        ),
      );
    },
    batalFaktur: async () => {
      const d = pilih(await dokumen("PURCHASE"));
      return d ? tx((t) => voidInvoice(t, ctx, d.id, "uji acak")) : "lewat";
    },
    batalRetur: async () => {
      const d = pilih(await dokumen("PURCHASE_RETURN"));
      return d ? tx((t) => voidReturn(t, ctx, d.id, "uji acak")) : "lewat";
    },
    batalNota: async () => {
      const d = pilih(await dokumen("POS_SALE"));
      return d ? tx((t) => voidSale(t, { branch: ref, userId: user.id }, { id: d.id, reason: "uji acak" })) : "lewat";
    },
    batalPesanan: async () => {
      const d = pilih(await dokumen("PURCHASE_ORDER"));
      return d ? tx((t) => voidOrder(t, ctx, d.id, "uji acak")) : "lewat";
    },
    tutup: async () => {
      const d = pilih(await dokumen("PURCHASE_ORDER"));
      return d ? tx((t) => closeOrder(t, ctx, d.id, !d.closedAt)) : "lewat";
    },
  };
  const bobot = [
    "pesanan",
    "pesanan",
    "pesanan",
    "dp",
    "dp",
    "dp",
    "terima",
    "terima",
    "terima",
    "terima",
    "langsung",
    "langsung",
    "retur",
    "retur",
    "retur",
    "returBebas",
    "returBebas",
    "returBebas",
    "jual",
    "jual",
    "jual",
    "jual",
    "batalFaktur",
    "batalRetur",
    "batalNota",
    "batalPesanan",
    "tutup",
  ];
  const hitung: Record<string, { ok: number; tolak: number }> = {};
  const alasan = new Map<string, number>();
  const jalan = async (nama: string) => {
    const h = (hitung[nama] ??= { ok: 0, tolak: 0 });
    try {
      if ((await LANGKAHNYA[nama]()) !== "lewat") h.ok++;
    } catch (e) {
      const bisnis =
        e instanceof PurchaseError || e instanceof StockError || e instanceof JournalError || e instanceof PosError;
      if (!bisnis) {
        gagal++;
        console.error(`GAGAL ${nama}: galat tak terduga`, e);
        return;
      }
      h.tolak++;
      const pesan = `${nama}: ${e.message.replace(/UJI7-\w+|\d[\d./]*(\/\w+)*/g, "#")}`;
      alasan.set(pesan, (alasan.get(pesan) ?? 0) + 1);
    }
  };

  const saldo = async (k: string) => {
    const r = await prisma.journalLine.aggregate({
      _sum: { debit: true, credit: true },
      where: { accountId: akun[k] },
    });
    return new D(r._sum.debit ?? 0).sub(r._sum.credit ?? 0);
  };
  const ids = barang.map((b) => b.id);
  const periksa = async (kapan: string, rinci: boolean) => {
    const beda: string[] = [];
    const sama = (nama: string, a: Dec, b: Dec) => {
      if (!a.eq(b)) beda.push(`${nama}: ${a.toFixed(2)} dan ${b.toFixed(2)}`);
      else if (rinci) console.log(`OK    ${nama}: ${a.toFixed(2)}`);
    };
    const jumlah = (x: Dec[]) => x.reduce((a, b) => a.add(b), new D(0));
    // nilai persediaan dihitung mandiri: isi lapisan FIFO dikurangi kekurangan yang belum tertutup (biaya sementara)
    const lapisan = jumlah(
      (await prisma.stockLayer.findMany({ where: { itemId: { in: ids } } })).map((l) => l.qtyRemaining.mul(l.unitCost)),
    );
    // pengembalian kekurangan tersimpan sebagai jumlah minus, jadi cukup dijumlahkan
    const kurang = jumlah(
      (await prisma.stockLayerUsage.findMany({ where: { layerId: null, movement: { itemId: { in: ids } } } })).map(
        (u) => u.qty.sub(u.coveredQty).mul(u.unitCost),
      ),
    );
    const gerakan = await prisma.stockMovement.count({ where: { itemId: { in: ids } } });
    const [nilai, buku] = [lapisan.sub(kurang), await saldo("ITEM_PERS")];
    // tiap gerakan dibulatkan ke sen, jadi selisihnya paling banyak setengah sen per pembulatan
    if (nilai.sub(buku).abs().gt(new D("0.01").mul(gerakan)))
      beda.push(`nilai persediaan: lapisan ${nilai.toFixed(2)}, akun ${buku.toFixed(2)}`);
    else if (rinci)
      console.log(`OK    nilai persediaan: lapisan ${nilai.toFixed(2)}, akun ${buku.toFixed(2)} (${gerakan} gerakan)`);
    const faktur = await prisma.document.findMany({
      where: { branchId: cab.id, type: "PURCHASE" },
      include: { lines: true },
    });
    const hutang: Dec[] = [];
    for (const f of faktur) hutang.push((await payableOf(prisma, f.id)).balance);
    sama("sisa hutang semua faktur = akun hutang", jumlah(hutang), (await saldo("BELI_KREDIT")).neg());
    if (hutang.some((h) => h.isNegative())) beda.push("ada hutang faktur minus");
    const pesanan = await prisma.document.findMany({
      where: { branchId: cab.id, type: "PURCHASE_ORDER" },
      include: { lines: true },
    });
    const dp: Dec[] = [];
    for (const o of pesanan) {
      const x = (await depositOf(prisma, o.id)).balance;
      dp.push(x);
      if (x.isNegative()) beda.push(`DP ${o.number} minus`);
      if ((o.status === "VOID" || o.closedAt) && x.gt(0)) beda.push(`DP ${o.number} tertinggal`);
      for (const l of o.lines) {
        const diterima = jumlah(
          faktur
            .filter((f) => f.status === "POSTED")
            .flatMap((f) => f.lines)
            .filter((fl) => fl.sourceLineId === l.id)
            .map((fl) => fl.qty),
        );
        if (!diterima.eq(l.fulfilledQty) || diterima.gt(l.qty))
          beda.push(
            `${o.number} baris ${l.lineNo}: diterima ${diterima}, tercatat ${l.fulfilledQty}, dipesan ${l.qty}`,
          );
      }
    }
    sama("sisa DP semua pesanan = akun uang muka", jumlah(dp), await saldo("PO_DP"));
    const bayar = await prisma.payment.findMany({ where: { branchId: cab.id } });
    // biaya lain yang dibayar terpisah keluar dari kas tanpa Payment
    const terpisah = jumlah(faktur.filter((f) => f.status === "POSTED" && f.otherCostSeparate).map((f) => f.otherCost));
    const arus = jumlah(bayar.map((p) => (p.direction === "IN" ? p.amount : p.amount.neg()))).sub(terpisah);
    let kas = new D(0);
    for (const k of ["PO_KAS", "BELI_TUNAI", "RB_TUNAI", "BANK", "KSR_TUNAI", "KAS2"]) kas = kas.add(await saldo(k));
    // retur tanpa faktur yang biayanya dibayar terpisah juga mengeluarkan kas tanpa Payment
    const returTerpisah = await prisma.document.findMany({
      where: { branchId: cab.id, type: "PURCHASE_RETURN", status: "POSTED", otherCostSeparate: true },
    });
    kas = kas.add(jumlah(returTerpisah.map((r) => r.otherCost)));
    sama("semua pembayaran dan biaya terpisah = akun kas dan bank", arus, kas);
    // isi gudang dihitung ulang dari dokumen yang masih berlaku
    const berlaku = await prisma.documentLine.findMany({
      where: {
        document: { branchId: cab.id, status: "POSTED", type: { in: ["PURCHASE", "PURCHASE_RETURN", "POS_SALE"] } },
        item: { type: "GOODS" },
      },
      include: { document: { select: { type: true } } },
    });
    const stok = await prisma.stockBalance.aggregate({ _sum: { qty: true }, where: { itemId: { in: ids } } });
    sama(
      "isi gudang = beli - retur - jual",
      jumlah(berlaku.map((l) => l.qty.mul(l.conversion).mul(l.document.type === "PURCHASE" ? 1 : -1))),
      stok._sum.qty ?? new D(0),
    );
    const rusak = (await verifyBalances(prisma, ids)).length + (await verifyLayers(prisma, ids)).length;
    if (rusak) beda.push(`${rusak} saldo atau lapisan stok tidak cocok`);
    beda.push(...(await netTidakCocok(cab.id)));
    const { ini, awalLalu } = duaBulan(cab.timezone);
    const rentang = await konteks([cab.id], awalLalu, ini);
    beda.push(...(await laporanBeliTidakCocok(rentang)), ...(await tagihanTidakCocok(rentang)));
    const jurnal = await prisma.journal.findMany({ where: { branchId: cab.id }, include: { lines: true } });
    const timpang = jurnal.filter((j) => !jumlah(j.lines.map((l) => l.debit.sub(l.credit))).isZero()).length;
    if (timpang) beda.push(`${timpang} jurnal tidak seimbang`);
    if (rinci)
      console.log(`OK    ${jurnal.length} jurnal, ${faktur.length} faktur, ${pesanan.length} pesanan diperiksa`);
    beda.forEach((b) => console.log("   ", b));
    cek(`${kapan}: ketidakcocokan`, beda.length, 0);
  };
  console.log(`benih ${BENIH}, ${LANGKAH} langkah`);
  for (let i = 0; i < LANGKAH;) {
    const n = i < LANGKAH / 2 ? 1 : bulat(1, 4); // paruh kedua: sampai 4 langkah bersamaan
    await Promise.all(Array.from({ length: n }, () => jalan(pilih(bobot))));
    const lama = i;
    i += n;
    if (Math.floor(i / 60) > Math.floor(lama / 60)) await periksa(`setelah ${i} langkah`, false);
  }
  // aksi yang kebetulan selalu ditolak dicoba lagi di antara langkah acak lain, supaya semuanya benar-benar teruji
  for (const k of new Set(bobot))
    for (let n = 0; n < 60 && !hitung[k]?.ok; n++) for (const x of [pilih(bobot), pilih(bobot), k]) await jalan(x);
  await periksa("akhir", true);
  console.log(
    Object.entries(hitung)
      .map(([k, v]) => `${k} ${v.ok} jadi/${v.tolak} ditolak`)
      .join(", "),
  );
  for (const [k, v] of [...alasan].sort((a, b) => b[1] - a[1])) console.log(`   ${v}x ${k}`);
  for (const k of new Set(bobot)) if (!hitung[k]?.ok) cek(`langkah ${k} pernah berhasil`, 0, "lebih dari 0");
}

main()
  .catch((e) => {
    gagal++;
    console.error(e);
  })
  .finally(async () => {
    await bersihkan().catch((e) => {
      gagal++;
      console.error(e);
    });
    console.log(gagal ? `\n${gagal} GAGAL` : "\nSEMUA LULUS");
    process.exitCode = gagal ? 1 : 0;
    await prisma.$disconnect();
  });
