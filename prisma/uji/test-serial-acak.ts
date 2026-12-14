// Uji acak nomor seri (Modul 10): semua transaksi dan pembatalannya pada barang berseri, sebagian bersamaan.
// Jumlah serial harus selalu sama dengan stok, riwayat sama dengan keadaan, dan nilai stok sama dengan buku besar.
// Cabang uji UJI10R, dihapus otomatis.   npx tsx prisma/uji/test-serial-acak.ts [jumlah langkah] [benih]
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { Prisma } from "../../src/generated/prisma/client";
import { JournalError } from "../../src/lib/accounting/journal";
import { localDate } from "../../src/lib/core/dates";
import { prisma } from "../../src/lib/core/prisma";
import { PosError } from "../../src/lib/pos/pos-pricing";
import { parseSale, postSale } from "../../src/lib/pos/pos-sale";
import { voidSale } from "../../src/lib/pos/pos-void";
import { openShift } from "../../src/lib/pos/shift";
import { parseDraft, PurchaseError } from "../../src/lib/purchase/purchase";
import { postInvoice, saveInvoice, voidInvoice } from "../../src/lib/purchase/purchase-invoice";
import {
  loadReturnable,
  parseReturn,
  postReturn,
  quoteReturn,
  voidReturn,
} from "../../src/lib/purchase/purchase-return";
import {
  loadSold,
  parseSalesReturn,
  postSalesReturn,
  quoteSalesReturn,
  voidSalesReturn,
} from "../../src/lib/sales/sales-return";
import { verifySerialHistory, verifySerials } from "../../src/lib/stock/serial";
import { StockError, verifyBalances, verifyLayers } from "../../src/lib/stock/stock";
import {
  parseStockDraft,
  postItemIn,
  postItemOut,
  saveStockDraft,
  voidStockDoc,
  type FormType,
} from "../../src/lib/stock/stock-doc";
import { countOpnameLine, createOpname, loadOpnameItems, postOpname } from "../../src/lib/stock/stock-opname";
import { postTransfer, receiveTransfer, rejectTransfer, voidTransfer } from "../../src/lib/stock/stock-send";
import { konteks, lapor, stokTidakCocok } from "./periksa-laporan";
import { siapkanKeuangan } from "./uji-keuangan-data";
import { barangBerseri, bersihkan, cek, hitung, nilaiStok, saldo, tx } from "./uji-stok-data";

const P = "UJI10R";
const D = Prisma.Decimal;
const LANGKAH = Number(process.argv[2] ?? 300);
let s = Number(process.argv[3] ?? 20261213);
const acak = () => {
  s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const bulat = (a: number, b: number) => a + Math.floor(acak() * (b - a + 1));
const pilih = <T>(x: readonly T[]): T => x[Math.floor(acak() * x.length)];
const kocok = <T>(x: T[]): T[] =>
  x
    .map((v) => [acak(), v] as const)
    .sort((a, b) => a[0] - b[0])
    .map((v) => v[1]);

async function main() {
  const d = await siapkanKeuangan(P);
  const barang = [await barangBerseri(P, "SA"), await barangBerseri(P, "SB")];
  const ids = barang.map((b) => b.id);
  const cabang = [d.A, d.B];
  type C = typeof d.A;
  const hari = (c: C) => localDate(new Date(), c.ctx.branch.timezone);
  for (const c of cabang)
    await tx((t) => openShift(t, { branchId: c.ctx.branch.id, userId: c.ctx.userId, openingCash: new D(0) }));

  let nomor = 0;
  /** Serial untuk barang masuk: biasanya baru, kadang nomor lama yang mungkin masih ada di stok. */
  const baru = async (itemId: number, n: number) => {
    const lama = acak() < 0.25 ? await prisma.itemSerial.findMany({ where: { itemId }, take: 60 }) : [];
    const out = new Set<string>();
    while (out.size < n) out.add(lama.length > 0 && acak() < 0.5 ? pilih(lama).serialNo : `N${++nomor}`);
    return [...out];
  };
  /** Serial untuk barang keluar: biasanya yang ada di gudang, kadang sengaja salah. */
  const ada = async (itemId: number, warehouseId: number, n: number) => {
    const rows = await prisma.itemSerial.findMany({
      where: acak() < 0.1 ? { itemId } : { itemId, warehouseId },
      orderBy: { id: "asc" },
    });
    return kocok(rows)
      .slice(0, n)
      .map((r) => r.serialNo);
  };
  const ambil = <T>(x: T[]): T => {
    if (x.length === 0) throw new StockError("(belum ada dokumen)");
    return acak() < 0.6 ? x[x.length - 1] : pilih(x);
  };
  const dok = (type: "POS_SALE" | "PURCHASE" | "PURCHASE_RETURN" | "SALES_RETURN", c: C) =>
    prisma.document.findMany({ where: { type, status: "POSTED", branchId: c.ctx.branch.id }, orderBy: { id: "asc" } });
  const dokStok = (type: FormType | "OPNAME", c: C) =>
    prisma.stockDocument.findMany({
      where: { type, status: "POSTED", branchId: c.ctx.branch.id },
      orderBy: { id: "asc" },
    });
  const jalan = (c: C) =>
    prisma.stockDocument.findMany({
      where: {
        type: "TRANSFER",
        status: "POSTED",
        receivedAt: null,
        branchId: { not: c.ctx.branch.id },
        toWarehouse: { branchId: c.ctx.branch.id },
      },
      orderBy: { id: "asc" },
    });
  const formulir = async (type: FormType, c: C, to?: number) => {
    const b = pilih(barang);
    const warehouseId = pilih(c.gudang);
    const n = bulat(1, 4);
    const serials = type === "ITEM_IN" ? await baru(b.id, n) : await ada(b.id, warehouseId, n);
    const lines = [{ itemUnitId: b.pcs, qty: String(Math.max(serials.length, 1)), cost: "60000.33", serials }];
    return tx((t) =>
      saveStockDraft(t, c.ctx, type, {
        id: null,
        clientKey: randomUUID(),
        input: parseStockDraft({ warehouseId, toWarehouseId: to, date: hari(c), lines }, type),
      }),
    );
  };
  const uang = (v: Prisma.Decimal) =>
    v.isZero() ? null : ({ method: "CASH", bankId: null, reference: null, amount: v.toFixed(2) } as const);

  const aksi: Record<string, (c: C) => Promise<unknown>> = {
    beli: async (c) => {
      const b = pilih(barang);
      const dus = acak() < 0.4;
      const serials = await baru(b.id, dus ? 5 : bulat(1, 4));
      const input = parseDraft({
        supplierId: d.supplier,
        warehouseId: pilih(c.gudang),
        date: hari(c),
        taxMode: "NONE",
        otherCost: "0",
        lines: [
          { itemUnitId: dus ? b.dus : b.pcs, qty: dus ? "1" : String(serials.length), price: "61000.10", serials },
        ],
      });
      await tx(async (t) => {
        const x = await saveInvoice(t, c.ctx, {
          id: null,
          clientKey: randomUUID(),
          orderId: null,
          dueDate: null,
          input,
        });
        await postInvoice(t, c.ctx, { id: x.id, deposit: "0", payment: null });
      });
    },
    batalBeli: async (c) => {
      const x = ambil(await dok("PURCHASE", c));
      await tx((t) => voidInvoice(t, c.ctx, x.id, "acak"));
    },
    returBeli: async (c) => {
      const x = ambil(await dok("PURCHASE", c));
      const inv = await loadReturnable(prisma, c.ctx.branch.id, x.id);
      const l = inv.lines[0];
      const serials = l.conversion.eq(1) ? kocok(l.serials).slice(0, bulat(1, 2)) : l.serials;
      const lines = [{ sourceLineId: l.id, qty: new D(serials.length).div(l.conversion).toString(), serials }];
      const input = parseReturn({ clientKey: randomUUID(), invoiceId: x.id, warehouseId: x.warehouseId, lines });
      await tx((t) => postReturn(t, c.ctx, input, uang(quoteReturn(inv, lines).refund)));
    },
    batalReturBeli: async (c) => {
      const x = ambil(await dok("PURCHASE_RETURN", c));
      await tx((t) => voidReturn(t, c.ctx, x.id, "acak"));
    },
    jual: async (c) => {
      const b = pilih(barang);
      const warehouseId = pilih(c.gudang);
      const serials = await ada(b.id, warehouseId, bulat(1, 3));
      const qty = Math.max(serials.length, 1);
      const total = String(qty * 100000);
      await tx((t) =>
        postSale(
          t,
          { branch: c.ctx.branch, userId: c.ctx.userId, canDiscount: false },
          parseSale({
            clientKey: randomUUID(),
            warehouseId,
            expectedTotal: total,
            payments: [{ method: "CASH", amount: total }],
            lines: [{ itemUnitId: b.pcs, qty: String(qty), serials }],
          }),
        ),
      );
    },
    batalJual: async (c) => {
      const x = ambil(await dok("POS_SALE", c));
      await tx((t) => voidSale(t, c.ctx, { id: x.id, reason: "acak" }));
    },
    returJual: async (c) => {
      const x = ambil(await dok("POS_SALE", c));
      const sold = await loadSold(prisma, c.ctx.branch.id, x.id);
      const serials = kocok(sold.lines[0].serials).slice(0, bulat(1, 2));
      const lines = [{ sourceLineId: sold.lines[0].id, qty: String(Math.max(serials.length, 1)), serials }];
      const input = parseSalesReturn({ clientKey: randomUUID(), invoiceId: x.id, lines });
      await tx((t) => postSalesReturn(t, c.ctx, input, uang(quoteSalesReturn(sold, lines).refund)));
    },
    batalReturJual: async (c) => {
      const x = ambil(await dok("SALES_RETURN", c));
      await tx((t) => voidSalesReturn(t, c.ctx, x.id, "acak"));
    },
    masuk: async (c) => {
      const x = await formulir("ITEM_IN", c);
      await tx((t) => postItemIn(t, c.ctx, x.id));
    },
    keluar: async (c) => {
      const x = await formulir("ITEM_OUT", c);
      await tx((t) => postItemOut(t, c.ctx, x.id));
    },
    pindah: async (c) => {
      const x = await formulir("TRANSFER", c, pilih(pilih(cabang).gudang));
      await tx((t) => postTransfer(t, c.ctx, x.id));
    },
    terima: async (c) => {
      const x = ambil(await jalan(c));
      await tx((t) => receiveTransfer(t, c.ctx, x.id));
    },
    tolakKiriman: async (c) => {
      const x = ambil(await jalan(c));
      await tx((t) => rejectTransfer(t, c.ctx, x.id, "acak"));
    },
    batalTransfer: async (c) => {
      const x = ambil(await dokStok("TRANSFER", c));
      await tx((t) => voidTransfer(t, c.ctx, x.id, "acak"));
    },
    opname: async (c) => {
      const warehouseId = pilih(c.gudang);
      const o = await tx((t) => createOpname(t, c.ctx, { clientKey: randomUUID(), warehouseId, note: null }));
      await tx((t) => loadOpnameItems(t, c.ctx, o.id, null));
      for (const l of await prisma.stockDocumentLine.findMany({ where: { stockDocumentId: o.id } })) {
        const catat = await prisma.itemSerial.findMany({ where: { itemId: l.itemId, warehouseId } });
        const fisik = catat.map((r) => r.serialNo).filter(() => acak() < 0.85);
        while (acak() < 0.3) fisik.push(`N${++nomor}`);
        await tx((t) => countOpnameLine(t, c.ctx, o.id, l.id, String(fisik.length), null, fisik));
        if (acak() < 0.5) await jalankan("jual"); // menghitung sambil berjualan
      }
      await tx((t) => postOpname(t, c.ctx, o.id));
    },
    batalMasuk: async (c) => {
      const x = ambil(await dokStok("ITEM_IN", c));
      await tx((t) => voidStockDoc(t, c.ctx, "ITEM_IN", x.id, "acak"));
    },
    batalKeluar: async (c) => {
      const x = ambil(await dokStok("ITEM_OUT", c));
      await tx((t) => voidStockDoc(t, c.ctx, "ITEM_OUT", x.id, "acak"));
    },
    batalOpname: async (c) => {
      const x = ambil(await dokStok("OPNAME", c));
      await tx((t) => voidStockDoc(t, c.ctx, "OPNAME", x.id, "acak"));
    },
  };
  const sering = [
    "beli",
    "beli",
    "beli",
    "masuk",
    "masuk",
    "jual",
    "jual",
    "jual",
    "returJual",
    "pindah",
    "pindah",
    "terima",
    "opname",
  ];
  const bobot = [...Object.keys(aksi), ...sering];
  const berhasil: Record<string, number> = Object.fromEntries(Object.keys(aksi).map((k) => [k, 0]));
  const ditolak = new Map<string, number>();
  async function jalankan(nama: string) {
    try {
      await aksi[nama](pilih(cabang));
      berhasil[nama]++;
    } catch (e) {
      const wajar = [StockError, PosError, PurchaseError, JournalError].some((K) => e instanceof K);
      if (!wajar) throw new Error(`${nama}: ${(e as Error).message}`, { cause: e });
      const pesan = `${nama}: ${(e as Error).message.replace(/\b[A-Z]*\d[\w/]*/g, "#").slice(0, 90)}`;
      ditolak.set(pesan, (ditolak.get(pesan) ?? 0) + 1);
    }
  }
  const periksa = async () => {
    const masalah: string[] = [];
    if ((await verifySerials(prisma, ids)).length) masalah.push("serial != stok");
    if ((await verifySerialHistory(prisma, ids)).length) masalah.push("riwayat != keadaan serial");
    if ((await verifyBalances(prisma, ids)).length) masalah.push("saldo != mutasi");
    if ((await verifyLayers(prisma, ids)).length) masalah.push("lapisan != saldo");
    if (await prisma.stockBalance.count({ where: { itemId: { in: ids }, qty: { lt: 0 } } })) masalah.push("stok minus");
    for (const c of cabang) {
      const [nilai, buku] = [await nilaiStok(c.ctx.branch.id), await saldo(c.ctx.branch.id, c.akun.ITEM_PERS)];
      if (nilai !== buku) masalah.push(`persediaan ${c.ctx.branch.code}: stok ${nilai}, buku ${buku}`);
    }
    const h = localDate(new Date(), d.A.ctx.branch.timezone);
    const ctx = await konteks(
      cabang.map((c) => c.ctx.branch.id),
      h,
      h,
    );
    masalah.push(...(await stokTidakCocok(ctx)));
    const riwayat = await lapor("persediaan", "serial-riwayat", ctx);
    const catatan = await prisma.serialHistory.count({ where: { serial: { itemId: { in: ids } } } });
    if (riwayat.n !== catatan) masalah.push(`laporan history serial ${riwayat.n} baris, seharusnya ${catatan}`);
    const daftar = await lapor("persediaan", "serial", ctx);
    if (daftar.n !== (await prisma.itemSerial.count({ where: { itemId: { in: ids } } })))
      masalah.push("laporan nomor seri tidak memuat semua nomor");
    const kosong = [...riwayat.baris, ...daftar.baris].filter((r) =>
      Object.entries(r).some(([k, x]) => x === null && k !== "Pelanggan / supplier"),
    );
    if (riwayat.baris.some((r) => /pembelian|retur beli/i.test(r.Transaksi!) && !r["Pelanggan / supplier"]))
      masalah.push("history serial pembelian tanpa supplier");
    if (kosong.length) masalah.push(`${kosong.length} baris serial tanpa keterangan`);
    return masalah.join("; ");
  };

  let rusak = "";
  for (let i = 1; i <= LANGKAH && !rusak; i++) {
    await Promise.all(Array.from({ length: acak() < 0.25 ? 3 : 1 }, () => jalankan(pilih(bobot))));
    if (i % 10 === 0 || i === LANGKAH) {
      rusak = await periksa();
      if (rusak) console.log(`langkah ${i}: ${rusak}`);
    }
  }
  // aksi yang kebetulan selalu ditolak dicoba lagi di antara langkah acak lain, supaya semuanya benar-benar teruji
  for (const k of new Set(bobot))
    for (let n = 0; n < 60 && !berhasil[k] && !rusak; n++)
      for (const x of [pilih(bobot), pilih(bobot), k]) await jalankan(x);
  rusak ||= await periksa();
  cek("serial, stok, riwayat, lapisan, dan buku besar cocok di setiap pemeriksaan", rusak, "");
  console.log("berhasil:", JSON.stringify(berhasil));
  console.log(
    [...ditolak]
      .sort((x, y) => y[1] - x[1])
      .map(([k, v]) => `  ${v}x ${k}`)
      .join("\n"),
  );
  if (LANGKAH >= 240)
    cek(
      "semua jenis transaksi pernah berhasil",
      Object.entries(berhasil)
        .filter(([, n]) => n === 0)
        .map(([k]) => k)
        .join(),
      "",
    );
}

main()
  .finally(() => bersihkan(P))
  .then(() => console.log(hitung.gagal ? `${hitung.gagal} GAGAL` : "SEMUA LULUS"))
  .finally(() => prisma.$disconnect());
