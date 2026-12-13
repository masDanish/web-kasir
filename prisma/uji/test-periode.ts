// Uji kunci periode (Modul 9 Tugas 2): dokumen di periode tertutup tidak bisa dibatalkan, dan periode tidak bisa ditutup di tengah transaksi.
// Dokumen dibuat hari ini lalu tanggalnya dipindah ke 2001. Cabang uji UJI10P, dihapus otomatis.   npx tsx prisma/uji/test-periode.ts
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { Prisma } from "../../src/generated/prisma/client";
import { assertPeriodOpen, PERIOD_LOCK, postJournal, reverseJournalById } from "../../src/lib/accounting/journal";
import { advisoryLock } from "../../src/lib/core/lock";
import { localDate } from "../../src/lib/core/dates";
import { parseSale, postSale } from "../../src/lib/pos/pos-sale";
import { voidSale } from "../../src/lib/pos/pos-void";
import { prisma } from "../../src/lib/core/prisma";
import { parseDraft } from "../../src/lib/purchase/purchase";
import { voidInvoice } from "../../src/lib/purchase/purchase-invoice";
import { closeOrder, postOrder, saveOrder, voidOrder } from "../../src/lib/purchase/purchase-order";
import { postReturn, voidReturn } from "../../src/lib/purchase/purchase-return";
import { voidSalesInvoice } from "../../src/lib/sales/sales-invoice";
import { postSalesReturn, voidSalesReturn } from "../../src/lib/sales/sales-return";
import { openShift } from "../../src/lib/pos/shift";
import { parseStockDraft, postItemIn, saveStockDraft, voidStockDoc } from "../../src/lib/stock/stock-doc";
import { postTransfer, rejectTransfer, voidTransfer } from "../../src/lib/stock/stock-send";
import { beli, jual, siapkanKeuangan } from "./uji-keuangan-data";
import { bersihkan, cek, hitung, tolak, tx } from "./uji-stok-data";

const P = "UJI10P";
const PERIODE = "2001-02";
const LAMA = new Date("2001-02-10T05:00:00Z");

async function main() {
  const sudahAda = await prisma.closedPeriod.findUnique({ where: { period: PERIODE } });
  const d = await siapkanKeuangan(P);
  const { ctx, gudang } = d.A;
  const jctx = d.jualCtx(d.A);
  const hariIni = localDate(new Date(), ctx.branch.timezone);
  const [b] = d.barang;
  const stok = async (type: "ITEM_IN" | "TRANSFER", to?: number) => {
    const x = await tx((t) =>
      saveStockDraft(t, ctx, type, {
        id: null,
        clientKey: randomUUID(),
        input: parseStockDraft(
          {
            warehouseId: gudang[0],
            toWarehouseId: to,
            date: hariIni,
            lines: [{ itemUnitId: b.pcs, qty: "2", cost: "1000" }],
          },
          type,
        ),
      }),
    );
    await tx<unknown>((t) => (type === "ITEM_IN" ? postItemIn : postTransfer)(t, ctx, x.id));
    return x.id;
  };
  const dok = (id: number) => prisma.document.update({ where: { id }, data: { date: LAMA } });
  const lama = (id: number) => prisma.stockDocument.update({ where: { id }, data: { date: LAMA } });
  const baris = async (documentId: number) =>
    (await prisma.documentLine.findFirstOrThrow({ where: { documentId } })).id;

  try {
    await beli(d, d.A, "100000");
    await tx((t) => openShift(t, { branchId: ctx.branch.id, userId: ctx.userId, openingCash: new Prisma.Decimal(0) }));
    const faktur = await beli(d, d.A, "20000");
    const fakturRetur = await beli(d, d.A, "20000");
    const rb = await tx(async (t) =>
      postReturn(
        t,
        ctx,
        {
          clientKey: randomUUID(),
          invoiceId: fakturRetur.id,
          warehouseId: gudang[0],
          lines: [{ sourceLineId: await baris(fakturRetur.id), qty: "1" }],
          note: null,
        },
        null,
      ),
    );
    const penjualan = await jual(d, d.A, "30000");
    const jualRetur = await jual(d, d.A, "30000");
    const rj = await tx(async (t) =>
      postSalesReturn(
        t,
        jctx,
        {
          clientKey: randomUUID(),
          invoiceId: jualRetur.id,
          lines: [{ sourceLineId: await baris(jualRetur.id), qty: "1" }],
          note: null,
        },
        null,
      ),
    );
    const nota = await tx((t) =>
      postSale(
        t,
        { ...ctx, canDiscount: false },
        parseSale({
          clientKey: randomUUID(),
          warehouseId: gudang[0],
          expectedTotal: "5000",
          payments: [{ method: "CASH", amount: "5000" }],
          lines: [{ itemUnitId: b.pcs, qty: "1" }],
        }),
      ),
    );
    const notaId = (await prisma.document.findFirstOrThrow({ where: { number: nota.number } })).id;
    const pesanan = await tx((t) =>
      saveOrder(t, ctx, {
        id: null,
        clientKey: randomUUID(),
        input: parseDraft({
          supplierId: d.supplier,
          warehouseId: gudang[0],
          date: hariIni,
          taxMode: "NONE",
          otherCost: "0",
          lines: [{ itemUnitId: b.pcs, qty: "1", price: "1000" }],
        }),
      }),
    );
    await tx((t) => postOrder(t, ctx, pesanan.id));
    const masuk = await stok("ITEM_IN");
    const kirim = await stok("TRANSFER", d.B.gudang[0]);
    const manual = await tx((t) =>
      postJournal(t, {
        branch: ctx.branch,
        date: LAMA,
        refType: "MANUAL",
        lines: [
          { accountId: d.beban, debit: "5" },
          { accountId: d.modal, credit: "5" },
        ],
      }),
    );
    for (const id of [faktur.id, rb.id, penjualan.id, rj.id, notaId, pesanan.id]) await dok(id);
    for (const id of [masuk, kirim]) await lama(id);
    if (!sudahAda) await prisma.closedPeriod.create({ data: { period: PERIODE } });

    const T = "yang sudah ditutup";
    await tolak("faktur beli", () => tx((t) => voidInvoice(t, ctx, faktur.id, "uji")), T);
    await tolak("retur beli", () => tx((t) => voidReturn(t, ctx, rb.id, "uji")), T);
    await tolak("faktur jual", () => tx((t) => voidSalesInvoice(t, jctx, penjualan.id, "uji")), T);
    await tolak("retur jual", () => tx((t) => voidSalesReturn(t, jctx, rj.id, "uji")), T);
    await tolak("nota kasir", () => tx((t) => voidSale(t, ctx, { id: notaId, reason: "uji" })), T);
    await tolak("pesanan", () => tx((t) => voidOrder(t, ctx, pesanan.id, "uji")), T);
    await tx((t) => closeOrder(t, ctx, pesanan.id, true));
    cek(
      "pesanan lama tetap bisa ditutup",
      (await prisma.document.findUniqueOrThrow({ where: { id: pesanan.id } })).closedAt !== null,
      true,
    );
    await tolak("item masuk", () => tx((t) => voidStockDoc(t, ctx, "ITEM_IN", masuk, "uji")), T);
    await tolak("transfer", () => tx((t) => voidTransfer(t, ctx, kirim, "uji")), T);
    await tx((t) => rejectTransfer(t, d.B.ctx, kirim, "uji"));
    cek(
      "kiriman lama tetap bisa ditolak penerima",
      (await prisma.stockDocument.findUniqueOrThrow({ where: { id: kirim } })).status,
      "VOID",
    );
    await tolak(
      "jurnal manual",
      () => tx((t) => reverseJournalById(t, { branch: ctx.branch, id: manual.journal!.id, date: new Date() })),
      T,
    );
    await tolak(
      "jurnal baru di bulan sebelum periode terakhir",
      () => tx((t) => assertPeriodOpen(t, ctx.branch, new Date("2000-05-01T00:00:00Z"))),
      "2000-05 sudah ditutup",
    );
    await tx((t) => assertPeriodOpen(t, ctx.branch, new Date("2001-03-01T00:00:00+07:00")));
    await tolak(
      "batas bulan memakai zona waktu cabang",
      () => tx((t) => assertPeriodOpen(t, ctx.branch, new Date("2001-02-28T23:59:59+07:00"))),
      "2001-02 sudah ditutup",
    );
    const baru = await jual(d, d.A, "10000");
    await tx((t) => voidSalesInvoice(t, jctx, baru.id, "uji"));
    cek(
      "dokumen hari ini tetap bisa dibatalkan",
      (await prisma.document.findUniqueOrThrow({ where: { id: baru.id } })).status,
      "VOID",
    );

    // penutupan harus menunggu transaksi yang sedang berjalan
    const urutan: string[] = [];
    let mulai!: () => void;
    const siap = new Promise<void>((r) => (mulai = r));
    const jalan = tx(async (t) => {
      await assertPeriodOpen(t, ctx.branch, new Date());
      mulai();
      await new Promise((r) => setTimeout(r, 400));
      urutan.push("transaksi selesai");
    });
    await siap;
    await Promise.all([
      jalan,
      tx(async (t) => {
        await advisoryLock(t, PERIOD_LOCK);
        urutan.push("periode dikunci");
      }),
    ]);
    cek("tutup periode menunggu transaksi", urutan.join(" > "), "transaksi selesai > periode dikunci");
    const bersama = await Promise.all(
      [1, 2].map(() =>
        tx(async (t) => {
          await assertPeriodOpen(t, ctx.branch, new Date());
          const a = Date.now();
          await new Promise((r) => setTimeout(r, 300));
          return [a, Date.now()];
        }),
      ),
    );
    cek("transaksi biasa tidak saling menunggu", bersama[0][0] < bersama[1][1] && bersama[1][0] < bersama[0][1], true);
  } finally {
    if (!sudahAda) await prisma.closedPeriod.deleteMany({ where: { period: PERIODE } });
    await bersihkan(P);
    await prisma.$disconnect();
  }
  console.log(hitung.gagal ? `${hitung.gagal} GAGAL` : "SEMUA LULUS");
  if (hitung.gagal) process.exitCode = 1;
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
