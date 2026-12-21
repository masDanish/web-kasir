// Uji setelan penjualan di Pengaturan Umum: pembulatan total, stok kurang ditolak, dan isi setelan yang rusak.
// Cabang uji UJISETEL, dihapus otomatis.   npx tsx prisma/uji/test-setelan-jual.ts
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { Prisma } from "../../src/generated/prisma/client";
import { computeTotals, roundingOf } from "../../src/lib/catalog/pricing";
import { toGeneral } from "../../src/lib/core/app-settings";
import { localDate } from "../../src/lib/core/dates";
import { prisma } from "../../src/lib/core/prisma";
import { parseSale, postSale } from "../../src/lib/pos/pos-sale";
import { openShift } from "../../src/lib/pos/shift";
import { parseSalesDraft } from "../../src/lib/sales/sales";
import { postSalesInvoice, saveSalesInvoice, voidSalesInvoice } from "../../src/lib/sales/sales-invoice";
import { loadSold, quoteSalesReturn } from "../../src/lib/sales/sales-return";
import { konteks, laporanJualTidakCocok, lapor } from "./periksa-laporan";
import { beli, siapkanKeuangan } from "./uji-keuangan-data";
import { bersihkan, cek, denganUmum, hitung, saldo, stok, tolak, tx } from "./uji-stok-data";

const P = "UJISETEL";
const D = Prisma.Decimal;

async function main() {
  const bulat = (v: string, n?: number) => roundingOf(new D(v), n).toString();
  cek(
    "ke atas, yang sudah pas tidak berubah",
    [
      bulat("10100", 500),
      bulat("10500", 500),
      bulat("0.01", 100),
      bulat("0", 100),
      bulat("10100", 0),
      bulat("10100"),
    ].join(" "),
    "400 0 99.99 0 0 0",
  );
  const t = computeTotals({ nets: ["10000"], otherCost: "50", taxMode: "EXCLUDE", taxRate: "11", roundTo: 100 });
  cek("pajak tidak ikut dibulatkan", `${t.tax} ${t.rounding} ${t.total}`, "1100 50 11200");
  const rusak = toGeneral({ roundTo: -5, stockCheck: "APA", remindDays: 1.5, warnBelowCost: "ya" });
  cek(
    "setelan rusak kembali ke bawaan",
    `${rusak.roundTo} ${rusak.stockCheck} ${rusak.remindDays} ${rusak.warnBelowCost}`,
    "0 WARN 0 false",
  );
  const pajakBeli = (v: object) => {
    const g = toGeneral(v);
    return `${g.purchaseTaxMode} ${g.purchaseTaxRate}`;
  };
  cek(
    "pajak bawaan pembelian: kosong, sah, rusak",
    [
      pajakBeli({}),
      pajakBeli({ purchaseTaxMode: "EXCLUDE", purchaseTaxRate: "12" }),
      pajakBeli({ purchaseTaxMode: "APA", purchaseTaxRate: "101" }),
      pajakBeli({ purchaseTaxMode: "INCLUDE", purchaseTaxRate: "1.234" }),
    ].join(" | "),
    "NONE 11 | EXCLUDE 12 | NONE 11 | INCLUDE 11",
  );

  await bersihkan(P);
  const d = await siapkanKeuangan(P);
  const c = d.A;
  const { branch } = c.ctx;
  const ctx = d.jualCtx(c);
  const hari = localDate(new Date(), branch.timezone);
  await beli(d, c, "10000");
  const akun = async (k: string) => new D(await saldo(branch.id, c.akun[k])).toString();

  const faktur = (qty: string, price: string, roundTo: number, stockCheck: "WARN" | "BLOCK" = "WARN", bayar?: string) =>
    denganUmum({ roundTo, stockCheck }, async (t) => {
      const x = await saveSalesInvoice(t, ctx, {
        id: null,
        clientKey: randomUUID(),
        orderId: null,
        dueDate: null,
        input: parseSalesDraft({
          customerId: d.pelanggan,
          warehouseId: c.gudang[0],
          date: hari,
          taxMode: "NONE",
          otherCost: "0",
          lines: [{ itemUnitId: d.barang[0].pcs, qty, price, discount: "0" }],
        }),
      });
      await postSalesInvoice(t, ctx, {
        id: x.id,
        deposit: "0",
        payment: bayar ? { method: "CASH", bankId: null, reference: null, amount: bayar } : null,
        overrideCredit: false,
      });
      return t.document.findUniqueOrThrow({ where: { id: x.id }, include: { lines: true } });
    });
  const f = await faktur("2", "5050", 500);
  cek("faktur: total, pembulatan, nilai baris", `${f.total} ${f.rounding} ${f.lines[0].netTotal}`, "10500 400 10100");
  cek(
    "jurnal: piutang, pembulatan, pendapatan",
    `${await akun("JUAL_KREDIT")} ${await akun("JUAL_BULAT")} ${await akun("ITEM_JUAL")}`,
    "10500 -400 -10100",
  );
  const sold = await loadSold(prisma, branch.id, f.id);
  cek(
    "retur tidak mengembalikan pembulatan",
    quoteSalesReturn(sold, [{ sourceLineId: sold.lines[0].id, qty: "2" }]).total.toString(),
    "10100",
  );

  await tx((t) => openShift(t, { branchId: branch.id, userId: ctx.userId, openingCash: new D(0) }));
  const nota = (qty: string, total: string, stockCheck: "WARN" | "BLOCK" = "WARN") =>
    denganUmum({ roundTo: 3000, stockCheck }, (t) =>
      postSale(
        t,
        { branch, userId: ctx.userId, canDiscount: false },
        parseSale({
          clientKey: randomUUID(),
          warehouseId: c.gudang[0],
          customerId: null,
          expectedTotal: total,
          payments: [{ method: "CASH", amount: "100000" }],
          sales: [],
          lines: [{ itemUnitId: d.barang[0].pcs, qty }],
        }),
      ),
    );
  await tolak("kasir: total tanpa pembulatan ditolak", () => nota("1", "5000"), "Total berubah");
  const n = await nota("1", "6000");
  cek("kasir: total dan kembalian", `${n.total} ${n.change}`, "6000 94000");
  cek("kasir: akun pembulatan", `${await akun("KSR_BULAT")} ${await akun("KSR_TUNAI")}`, "-1000 6000");

  const sisa = new D(await stok(d.barang[0].id, c.gudang[0])).toString();
  await tolak("stok kurang ditolak di faktur", () => faktur("8", "5000", 0, "BLOCK"), "Stok tidak cukup");
  await tolak("stok kurang ditolak di kasir", () => nota("8", "42000", "BLOCK"), "Stok tidak cukup");
  cek("stok tetap", new D(await stok(d.barang[0].id, c.gudang[0])).toString(), sisa);
  await faktur("7", "5000", 0, "BLOCK");
  cek("pas habis masih boleh", new D(await stok(d.barang[0].id, c.gudang[0])).toString(), "0");
  await faktur("1", "5000", 0);
  cek("bawaan: stok minus tetap boleh", new D(await stok(d.barang[0].id, c.gudang[0])).toString(), "-1");

  const lap = await konteks([branch.id], hari, hari);
  const { total } = await lapor("penjualan", "penjualan", lap);
  cek("laporan penjualan", `${total["Nilai barang"]} ${total.Pembulatan} ${total.Total}`, "55100 1400 56500");
  cek("laporan = buku besar", (await laporanJualTidakCocok(lap)).join("; "), "");
  await tx((t) => voidSalesInvoice(t, ctx, f.id, "uji"));
  cek("pembatalan membalik pembulatan", await akun("JUAL_BULAT"), "0");
}

main()
  .catch((e) => {
    hitung.gagal++;
    console.error(e);
  })
  .finally(async () => {
    await bersihkan(P);
    await prisma.$disconnect();
    console.log(hitung.gagal ? `${hitung.gagal} GAGAL` : "SEMUA LULUS");
    process.exitCode = hitung.gagal ? 1 : 0;
  });
