// Uji gabungan acak keuangan (Modul 9 Tugas 7): faktur, retur, pelunasan banyak faktur, saldo awal, kas, dan semua pembatalannya, sebagian
// bersamaan. Sisa tagihan, uang, dan potongan dari dokumen dicocokkan dengan buku besar. Cabang uji UJI10R, dihapus otomatis.
//   npx tsx prisma/uji/test-keuangan-acak.ts [jumlah langkah] [benih]
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { Prisma } from "../../src/generated/prisma/client";
import { parseCash, postCash, voidCash } from "../../src/lib/accounting/cash";
import { FinanceError } from "../../src/lib/accounting/finance";
import { JournalError } from "../../src/lib/accounting/journal";
import { localDate } from "../../src/lib/core/dates";
import {
  currentOpening,
  parseOpening,
  parseOpeningDebt,
  postOpeningDebt,
  saveAccountOpening,
  voidOpeningDebt,
} from "../../src/lib/accounting/opening-balance";
import { PosError } from "../../src/lib/pos/pos-pricing";
import { prisma } from "../../src/lib/core/prisma";
import { PurchaseError, type MoneyInput } from "../../src/lib/purchase/purchase";
import { payableFrom, payableSelect, voidInvoice } from "../../src/lib/purchase/purchase-invoice";
import { loadReturnable, postReturn, quoteReturn, voidReturn } from "../../src/lib/purchase/purchase-return";
import { customerReceivable } from "../../src/lib/sales/receivable";
import { voidSalesInvoice } from "../../src/lib/sales/sales-invoice";
import { loadSold, postSalesReturn, quoteSalesReturn, voidSalesReturn } from "../../src/lib/sales/sales-return";
import {
  openBills,
  clearGiro,
  parseSettlement,
  postSettlement,
  voidSettlement,
  type Side,
} from "../../src/lib/accounting/settlement";
import { StockError } from "../../src/lib/stock/stock";
import {
  bukuTidakCocok,
  kasJurnalTidakCocok,
  konteks,
  labaNeracaTidakCocok,
  tagihanTidakCocok,
} from "./periksa-laporan";
import { beli, jual, siapkanKeuangan } from "./uji-keuangan-data";
import { bersihkan, cek, hitung, tx } from "./uji-stok-data";

const P = "UJI10R";
const D = Prisma.Decimal;
const LANGKAH = Number(process.argv[2] ?? 250);
let s = Number(process.argv[3] ?? 20261213);
const acak = () => {
  s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const bulat = (a: number, b: number) => a + Math.floor(acak() * (b - a + 1));
const pilih = <T>(x: readonly T[]): T => x[Math.floor(acak() * x.length)];
class Kosong extends FinanceError {}
const ambil = <T>(x: T[]): T => {
  if (x.length === 0) throw new Kosong("(belum ada)");
  return pilih(x);
};

async function main() {
  const d = await siapkanKeuangan(P);
  const cabang = [d.A, d.B];
  type C = typeof d.A;
  const hariIni = localDate(new Date(), "Asia/Jakarta");
  const uang = () => `${bulat(1, 90)}${pilih(["000", "500", "250"])}`;
  const total = () => `${bulat(1, 90)}0${pilih(["00", "50", "10"])}`;
  const sisi = (): Side => pilih(["hutang", "piutang"]);
  const pihak = (side: Side) => (side === "hutang" ? d.supplier : d.pelanggan);
  const dok = (
    c: C,
    type: "PURCHASE" | "SALE" | "PURCHASE_RETURN" | "SALES_RETURN" | "OPENING_PAYABLE" | "OPENING_RECEIVABLE",
  ) =>
    prisma.document.findMany({ where: { type, status: "POSTED", branchId: c.ctx.branch.id }, orderBy: { id: "asc" } });
  const kembali = (v: Prisma.Decimal): MoneyInput | null =>
    v.isZero() ? null : { method: "CASH", bankId: null, reference: null, amount: v.toFixed(2) };
  const kasAkun = (c: C) => [c.akun.BELI_TUNAI, c.akun.JUAL_TUNAI, d.rekening];

  const aksi: Record<string, (c: C) => Promise<unknown>> = {
    beli: async (c) => {
      const t = total();
      await beli(d, c, t, acak() < 0.3 ? new D(t).div(2).toFixed(2) : null);
    },
    jual: async (c) => {
      const t = total();
      await jual(d, c, t, acak() < 0.3 ? t : null);
    },
    saldoAwalTagihan: async (c) => {
      const side = sisi();
      await tx((t) =>
        postOpeningDebt(
          t,
          c.ctx,
          side,
          parseOpeningDebt(
            {
              clientKey: randomUUID(),
              partyId: pihak(side),
              externalNo: `L-${bulat(1, 40)}`,
              date: hariIni,
              total: uang(),
            },
            side,
          ),
        ),
      );
    },
    bayar: async (c) => {
      const side = sisi();
      const bills = (await openBills(prisma, side, { branchId: c.ctx.branch.id, partyId: pihak(side), take: 50 }))
        .filter(() => acak() < 0.5)
        .slice(0, 5);
      if (bills.length === 0) throw new Kosong("(tidak ada tagihan)");
      const lines = bills.map((b) => {
        const penuh = acak() < 0.5;
        const amount = penuh
          ? new D(b.balance)
          : new D(b.balance).mul(bulat(10, 99)).div(100).toDecimalPlaces(2, D.ROUND_DOWN);
        const potong =
          acak() < 0.3 ? D.min(new D(bulat(1, 500)), amount.div(2).toDecimalPlaces(2, D.ROUND_DOWN)) : new D(0);
        return {
          documentId: b.id,
          amount: (penuh ? amount.sub(potong) : amount).toFixed(2),
          discount: potong.toFixed(2),
        };
      });
      const amount = lines.reduce((x, l) => x.add(l.amount), new D(0)).toFixed(2);
      const raw = {
        clientKey: randomUUID(),
        partyId: pihak(side),
        date: hariIni,
        money: pilih([
          { method: "CASH", amount },
          { method: "TRANSFER", bankId: d.bank, amount },
          { method: "GIRO", bankId: d.bank, amount, reference: "BG acak" },
        ]),
        lines,
      };
      const simpan = () => tx((t) => postSettlement(t, c.ctx, side, parseSettlement(raw, side)));
      if (acak() < 0.3) await Promise.all([simpan(), simpan()]);
      else await simpan(); // tombol ditekan dua kali
    },
    batalBayar: async (c) => {
      const x = ambil(
        await prisma.payment.findMany({
          where: { branchId: c.ctx.branch.id, clientKey: { not: null }, reversedBy: null },
          orderBy: { id: "asc" },
        }),
      );
      await tx((t) => voidSettlement(t, c.ctx, x.supplierId ? "hutang" : "piutang", x.id, "acak"));
    },
    cairGiro: async (c) => {
      const x = ambil(
        await prisma.payment.findMany({
          where: { branchId: c.ctx.branch.id, method: "GIRO", clearedAt: null, reversesId: null, reversedBy: null },
          orderBy: { id: "asc" },
        }),
      );
      await tx((t) => clearGiro(t, c.ctx, x.supplierId ? "hutang" : "piutang", x.id, hariIni));
    },
    batalBeli: async (c) => {
      const x = ambil(await dok(c, "PURCHASE"));
      await tx((t) => voidInvoice(t, c.ctx, x.id, "acak"));
    },
    batalJual: async (c) => {
      const x = ambil(await dok(c, "SALE"));
      await tx((t) => voidSalesInvoice(t, d.jualCtx(c), x.id, "acak"));
    },
    batalSaldoAwal: async (c) => {
      const side = sisi();
      const x = ambil(await dok(c, side === "hutang" ? "OPENING_PAYABLE" : "OPENING_RECEIVABLE"));
      await tx((t) => voidOpeningDebt(t, c.ctx, side, x.id, "acak"));
    },
    returBeli: async (c) => {
      const x = ambil(await dok(c, "PURCHASE"));
      const inv = await loadReturnable(prisma, c.ctx.branch.id, x.id);
      const lines = [{ sourceLineId: inv.lines[0].id, qty: String(bulat(1, 6)) }];
      await tx((t) =>
        postReturn(
          t,
          c.ctx,
          { clientKey: randomUUID(), invoiceId: x.id, warehouseId: c.gudang[0], lines, note: null },
          kembali(quoteReturn(inv, lines).refund),
        ),
      );
    },
    returJual: async (c) => {
      const x = ambil(await dok(c, "SALE"));
      const sold = await loadSold(prisma, c.ctx.branch.id, x.id);
      const lines = [{ sourceLineId: sold.lines[0].id, qty: String(bulat(1, 6)) }];
      await tx((t) =>
        postSalesReturn(
          t,
          d.jualCtx(c),
          { clientKey: randomUUID(), invoiceId: x.id, lines, note: null },
          kembali(quoteSalesReturn(sold, lines).refund),
        ),
      );
    },
    batalReturBeli: async (c) => {
      const x = ambil(await dok(c, "PURCHASE_RETURN"));
      await tx((t) => voidReturn(t, c.ctx, x.id, "acak"));
    },
    batalReturJual: async (c) => {
      const x = ambil(await dok(c, "SALES_RETURN"));
      await tx((t) => voidSalesReturn(t, d.jualCtx(c), x.id, "acak"));
    },
    kas: async (c) => {
      const type = pilih(["IN", "OUT", "TRANSFER"] as const);
      const [dari, ke] = acak() < 0.5 ? [c.akun.BELI_TUNAI, d.rekening] : [d.rekening, c.akun.JUAL_TUNAI];
      const lines =
        type === "TRANSFER"
          ? [{ accountId: ke, amount: uang() }]
          : Array.from({ length: bulat(1, 3) }, () => ({
              accountId: pilih([d.beban, d.pendapatan, d.modal]),
              amount: uang(),
            }));
      await tx((t) =>
        postCash(
          t,
          c.ctx,
          type,
          parseCash({ clientKey: randomUUID(), date: hariIni, accountId: dari, note: "acak", lines }, type),
        ),
      );
    },
    batalKas: async (c) => {
      const x = ambil(
        await prisma.cashTransaction.findMany({ where: { branchId: c.ctx.branch.id, status: "POSTED" } }),
      );
      await tx((t) => voidCash(t, c.ctx, x.type, x.id, "acak"));
    },
    saldoAwalAkun: async (c) => {
      const seen = (await currentOpening(prisma, c.ctx.branch.id))?.id ?? null;
      await tx((t) =>
        saveAccountOpening(
          t,
          c.ctx,
          parseOpening({
            clientKey: randomUUID(),
            date: hariIni,
            seen,
            lines: [
              { accountId: d.rekening, debit: uang(), credit: "0" },
              { accountId: d.modal, debit: "0", credit: uang() },
            ],
          }),
        ),
      );
    },
  };
  const bobot = [
    "beli",
    "beli",
    "beli",
    "jual",
    "jual",
    "jual",
    "saldoAwalTagihan",
    "saldoAwalTagihan",
    "bayar",
    "bayar",
    "bayar",
    "bayar",
    "bayar",
    "batalBayar",
    "batalBayar",
    "cairGiro",
    "cairGiro",
    "batalBeli",
    "batalJual",
    "batalSaldoAwal",
    "returBeli",
    "returBeli",
    "returJual",
    "returJual",
    "batalReturBeli",
    "batalReturJual",
    "batalReturJual",
    "kas",
    "kas",
    "batalKas",
    "saldoAwalAkun",
  ];
  const berhasil: Record<string, number> = Object.fromEntries(Object.keys(aksi).map((k) => [k, 0]));
  const ditolak = new Map<string, number>();
  const jalankan = async (nama: string) => {
    try {
      await aksi[nama](pilih(cabang));
      berhasil[nama]++;
    } catch (e) {
      if (!(
        e instanceof FinanceError ||
        e instanceof StockError ||
        e instanceof PosError ||
        e instanceof PurchaseError ||
        e instanceof JournalError
      ))
        throw new Error(`${nama}: ${(e as Error).message}`, { cause: e });
      const pesan = `${nama}: ${e.message.replace(/\d[\w/.]*/g, "#").slice(0, 90)}`;
      ditolak.set(pesan, (ditolak.get(pesan) ?? 0) + 1);
    }
  };

  const periksa = async () => {
    const masalah: string[] = [];
    let piutangSemua = new D(0);
    for (const c of cabang) {
      const branchId = c.ctx.branch.id;
      const nama = c.ctx.branch.code;
      const besar = async (ids: number[]) => {
        const r = await prisma.journalLine.aggregate({
          _sum: { debit: true, credit: true },
          where: { accountId: { in: ids }, journal: { branchId } },
        });
        return new D(r._sum.debit ?? 0).sub(r._sum.credit ?? 0);
      };
      const sama = (apa: string, a: Prisma.Decimal, b: Prisma.Decimal) => {
        if (!a.eq(b)) masalah.push(`${nama} ${apa}: dokumen ${a} != buku besar ${b}`);
      };
      for (const [side, types, key, arah] of [
        ["hutang", ["PURCHASE", "OPENING_PAYABLE"], "BELI_KREDIT", "OUT"],
        ["piutang", ["SALE", "OPENING_RECEIVABLE"], "JUAL_KREDIT", "IN"],
      ] as const) {
        const sisa = (
          await prisma.document.findMany({
            where: { branchId, type: { in: [...types] } },
            select: { ...payableSelect, number: true },
          })
        ).map((x) => ({ number: x.number, ...payableFrom(x, arah) }));
        for (const x of sisa) if (x.balance.isNegative()) masalah.push(`${x.number} sisa minus ${x.balance}`);
        const jumlah = sisa.reduce((t, x) => t.add(x.balance), new D(0));
        // BG yang belum cair sudah mengurangi sisa tagihan, tetapi belum masuk buku besar
        const tunggu = (
          await prisma.payment.findMany({
            where: {
              branchId,
              method: "GIRO",
              clearedAt: null,
              reversesId: null,
              reversedBy: null,
              direction: arah,
            },
            include: { allocations: true },
          })
        ).flatMap((x) => x.allocations);
        const belum = tunggu.reduce((t, a) => t.add(a.amount).add(a.discount), new D(0));
        sama(side, jumlah.add(belum), (await besar([c.akun[key]])).mul(side === "hutang" ? -1 : 1));
        sama(
          `daftar tagihan ${side}`,
          (await openBills(prisma, side, { branchId, take: 10_000 })).reduce((t, x) => t.add(x.balance), new D(0)),
          jumlah,
        );
        const potongan = await prisma.$queryRaw<
          { v: Prisma.Decimal | null }[]
        >`SELECT SUM(CASE WHEN p."direction"::text = ${arah} THEN a."discount" ELSE -a."discount" END) v FROM "PaymentAllocation" a JOIN "Payment" p ON p."id" = a."paymentId" WHERE p."branchId" = ${branchId} AND (p."method" <> 'GIRO' OR p."clearedAt" IS NOT NULL) AND p.${side === "hutang" ? Prisma.sql`"supplierId"` : Prisma.sql`"customerId"`} IS NOT NULL`;
        sama(
          `potongan ${side}`,
          new D(potongan[0].v ?? 0),
          (await besar([c.akun[side === "hutang" ? "HU_POT" : "PI_POT"]])).mul(side === "hutang" ? -1 : 1),
        );
        if (side === "piutang") piutangSemua = piutangSemua.add(jumlah);
      }
      // uang: pembayaran + kas + saldo awal = saldo semua akun kas dan bank
      const bayar = await prisma.payment.groupBy({
        by: ["direction"],
        where: { branchId, NOT: { method: "GIRO", clearedAt: null } },
        _sum: { amount: true },
      });
      const kas = await prisma.cashTransaction.groupBy({
        by: ["type"],
        where: { branchId, status: "POSTED" },
        _sum: { total: true },
      });
      const b = (k: string) => new D(bayar.find((x) => x.direction === k)?._sum.amount ?? 0);
      const k = (t: string) => new D(kas.find((x) => x.type === t)?._sum.total ?? 0);
      const awal =
        (await currentOpening(prisma, branchId))?.lines.find((l) => l.accountId === d.rekening)?.debit ?? new D(0);
      sama("kas dan bank", b("IN").sub(b("OUT")).add(k("IN")).sub(k("OUT")).add(awal), await besar(kasAkun(c)));
    }
    if (!(await customerReceivable(prisma, d.pelanggan)).eq(piutangSemua))
      masalah.push("piutang pelanggan != jumlah fakturnya");
    const pincang = await prisma.$queryRaw<
      { n: number }[]
    >`SELECT COUNT(*)::int n FROM (SELECT l."journalId" FROM "JournalLine" l JOIN "Journal" j ON j."id" = l."journalId" JOIN "Branch" b ON b."id" = j."branchId" WHERE b."code" LIKE ${`${P}%`} GROUP BY 1 HAVING SUM(l."debit") <> SUM(l."credit")) x`;
    if (pincang[0].n) masalah.push(`${pincang[0].n} jurnal tidak seimbang`);
    const ctx = await konteks(
      cabang.map((c) => c.ctx.branch.id),
      hariIni,
      hariIni,
    );
    masalah.push(
      ...(await tagihanTidakCocok(ctx)),
      ...(await kasJurnalTidakCocok(ctx)),
      ...(await bukuTidakCocok(ctx)),
      ...(await labaNeracaTidakCocok(ctx)),
    );
    return masalah;
  };

  try {
    for (const c of cabang) await beli(d, c, "100000");
    let n = 0;
    while (n < LANGKAH) {
      const serentak = acak() < 0.4 ? bulat(2, 4) : 1;
      await Promise.all(Array.from({ length: serentak }, () => jalankan(pilih(bobot))));
      n += serentak;
      if (n % 25 < serentak) {
        const m = await periksa();
        if (m.length) {
          cek(`langkah ${n}`, m.join("; "), "");
          break;
        }
      }
    }
    // aksi yang kebetulan selalu ditolak dicoba lagi di antara langkah acak lain, supaya semuanya benar-benar teruji
    for (const k of new Set(bobot))
      for (let i = 0; i < 60 && !berhasil[k] && !hitung.gagal; i++)
        // retur jual hanya bisa dibatalkan bila barangnya dulu dijual dari stok yang ada, jadi stoknya diisi dulu
        for (const x of k === "batalReturJual"
          ? ["beli", "beli", "jual", "returJual", k]
          : [pilih(bobot), pilih(bobot), k])
          await jalankan(x);
    cek(`dokumen = buku besar setelah ${n} langkah`, (await periksa()).join("; "), "");
    console.log("Berhasil:", JSON.stringify(berhasil));
    console.log(
      "Ditolak aturan:\n" +
        [...ditolak]
          .sort((a, b) => b[1] - a[1])
          .map(([p, j]) => `  ${j}x ${p}`)
          .join("\n"),
    );
    cek(
      "semua jenis aksi pernah berhasil",
      Object.entries(berhasil)
        .filter(([, v]) => v === 0)
        .map(([k]) => k)
        .join() || "ya",
      "ya",
    );
  } finally {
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
