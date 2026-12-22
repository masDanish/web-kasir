// Uji retur penjualan tanpa faktur dan retur yang memotong piutang faktur lain. Angkanya hitungan tangan.
// Cabang uji UJIRJB, dihapus otomatis.   npx tsx prisma/uji/test-retur-jual-bebas.ts
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { Prisma } from "../../src/generated/prisma/client";
import { prisma } from "../../src/lib/core/prisma";
import type { MoneyInput } from "../../src/lib/purchase/purchase";
import { receivableOf } from "../../src/lib/sales/receivable";
import type { SalesCtx } from "../../src/lib/sales/sales";
import { voidSalesInvoice } from "../../src/lib/sales/sales-invoice";
import {
  parseFreeSalesReturn,
  parseSalesReturn,
  postFreeSalesReturn,
  postSalesReturn,
  voidSalesReturn,
} from "../../src/lib/sales/sales-return";
import { verifyBalances, verifyLayers } from "../../src/lib/stock/stock";
import { beli, jual, siapkanKeuangan } from "./uji-keuangan-data";
import { barangBerseri, bersihkan, cek, hitung, saldo, stok, tolak, tx } from "./uji-stok-data";

const P = "UJIRJB";
const tunai = (amount: string): MoneyInput => ({ method: "CASH", bankId: null, reference: null, amount });

async function main() {
  await bersihkan(P);
  const d = await siapkanKeuangan(P);
  const c = d.A;
  const ctx = d.jualCtx(c);
  const [b] = d.barang;
  const gudang = c.gudang[0];
  await beli(d, c, "10000"); // 10 pcs @1.000
  const f1 = await jual(d, c, "20000"); // 10 pcs @2.000, kredit
  await beli(d, c, "10000");
  const f2 = await jual(d, c, "15000"); // kredit
  await prisma.item.update({ where: { id: b.id }, data: { costPrice: "700" } }); // pembelian mengisinya 1.000
  const sisa = async (id: number) => (await receivableOf(prisma, id)).balance.toString();
  type X = {
    lines?: object[];
    offsets?: object[];
    refund?: MoneyInput | null;
    ctx?: SalesCtx;
    kunci?: string;
    isi?: object;
  };
  const bebas = (x: X = {}) =>
    tx((t) =>
      postFreeSalesReturn(
        t,
        x.ctx ?? ctx,
        parseFreeSalesReturn({
          clientKey: x.kunci ?? randomUUID(),
          customerId: d.pelanggan,
          warehouseId: gudang,
          date: "2026-01-01",
          taxMode: "NONE",
          otherCost: "0",
          note: "",
          lines: x.lines ?? [{ itemUnitId: b.pcs, qty: "3", price: "2000", discount: "0" }],
          offsets: x.offsets ?? [],
          ...x.isi,
        }),
        x.refund ?? null,
      ),
    );
  const KUNCI = ["JUAL_KREDIT", "RJ_TUNAI", "RJ_PAJAK", "ITEM_JUAL", "ITEM_PERS", "ITEM_HPP"];
  const beda = async (fn: () => Promise<unknown>) => {
    const baca = () => Promise.all(KUNCI.map((k) => saldo(c.ctx.branch.id, c.akun[k])));
    const awal = await baca();
    await fn();
    const akhir = await baca();
    return KUNCI.flatMap((k, i) => {
      const v = new Prisma.Decimal(akhir[i]).sub(awal[i]);
      return v.isZero() ? [] : `${k} ${v}`;
    }).join(", ");
  };

  console.log("-- ditolak");
  await tolak("uang kembali belum pas", () => bebas({ refund: tunai("5000") }), "harus 6000.00");
  await tolak("tanpa uang kembali", () => bebas(), "harus 6000.00");
  await tolak(
    "melebihi nilai retur",
    () => bebas({ offsets: [{ documentId: f1.id, amount: "6001" }] }),
    "melebihi nilai",
  );
  await tolak(
    "melebihi sisa piutang",
    () =>
      bebas({
        lines: [{ itemUnitId: b.pcs, qty: "10", price: "2000", discount: "0" }],
        offsets: [{ documentId: f2.id, amount: "15001" }],
      }),
    "melebihi sisa piutang (15000.00)",
  );
  await tolak(
    "pelanggan umum tidak punya piutang",
    () => bebas({ offsets: [{ documentId: f1.id, amount: "6000" }], isi: { customerId: null } }),
    "bukan milik pelanggan",
  );
  await tolak(
    "mengetik harga tanpa hak",
    () => bebas({ ctx: { ...ctx, canPrice: false }, refund: tunai("6000") }),
    "tidak punya hak mengubah",
  );
  await tolak(
    "biaya terpisah tanpa akun kas",
    () => bebas({ refund: tunai("6000"), isi: { otherCost: "500", accounts: { otherCostSeparate: true } } }),
    "Pilih akun kas",
  );
  await tolak(
    "akun biaya berupa kas",
    () => bebas({ refund: tunai("6500"), isi: { otherCost: "500", accounts: { otherCostAccountId: d.rekening } } }),
    "kas atau bank",
  );
  await tolak(
    "gudang cabang lain",
    () => bebas({ refund: tunai("6000"), isi: { warehouseId: d.B.gudang[0] } }),
    "Gudang",
  );
  const seri = await barangBerseri(P);
  await tolak(
    "barang bernomor seri",
    () => bebas({ lines: [{ itemUnitId: seri.pcs, qty: "1", price: "5", discount: "0" }], refund: tunai("5") }),
    "nomor seri",
  );

  console.log("-- tanpa faktur");
  const awal = await stok(b.id, gudang);
  const kunci = randomUUID();
  let id = 0;
  cek(
    "jurnal: piutang 4.000, tunai 2.000, HPP 3 x 700",
    await beda(async () => {
      const r = await Promise.all(
        [1, 2].map(() => bebas({ kunci, offsets: [{ documentId: f1.id, amount: "4000" }], refund: tunai("2000") })),
      );
      cek("klik dua kali satu retur", r[0].id === r[1].id, true);
      id = r[0].id;
    }),
    "JUAL_KREDIT -4000, RJ_TUNAI -2000, ITEM_JUAL 6000, ITEM_PERS 2100, ITEM_HPP -2100",
  );
  cek("stok bertambah", new Prisma.Decimal(await stok(b.id, gudang)).sub(awal).toString(), "3");
  cek("piutang berkurang", `${await sisa(f1.id)} ${await sisa(f2.id)}`, "16000 15000");
  const dok = await prisma.document.findUniqueOrThrow({ where: { id }, include: { lines: true, sales: true } });
  cek("tanpa asal dan tanpa komisi", `${dok.sourceId} ${dok.sales.length} HPP ${dok.lines[0].cost}`, "null 0 HPP 2100");
  await tolak(
    "faktur yang dipotong tidak bisa dibatalkan",
    () => tx((t) => voidSalesInvoice(t, ctx, f1.id, "uji")),
    "dipotong retur lain",
  );
  cek(
    "pembatalan membalik semuanya",
    await beda(() => tx((t) => voidSalesReturn(t, ctx, id, "uji"))),
    "JUAL_KREDIT 4000, RJ_TUNAI 2000, ITEM_JUAL -6000, ITEM_PERS -2100, ITEM_HPP 2100",
  );
  cek("stok kembali", String(await stok(b.id, gudang)), String(awal));
  cek("piutang kembali", await sisa(f1.id), "20000");
  cek(
    "pajak di atas harga, pelanggan umum, tunai",
    await beda(() =>
      bebas({
        lines: [{ itemUnitId: b.pcs, qty: "1", price: "1000", discount: "10" }],
        isi: { customerId: null, taxMode: "EXCLUDE", taxRate: "11" },
        refund: tunai("999"),
      }),
    ),
    "RJ_TUNAI -999, RJ_PAJAK 99, ITEM_JUAL 900, ITEM_PERS 700, ITEM_HPP -700",
  );

  console.log("-- biaya lain dan akun pilihan (ikut iPOS 2026-12-22)");
  const PILIH = { REKENING: d.rekening, BEBAN: d.beban, JUAL_BIAYA: c.akun.JUAL_BIAYA, RJ_TUNAI: c.akun.RJ_TUNAI };
  const bedaPilih = async (fn: () => Promise<unknown>) => {
    const baca = () => Promise.all(Object.values(PILIH).map((a) => saldo(c.ctx.branch.id, a)));
    const awal = await baca();
    await fn();
    const akhir = await baca();
    return Object.keys(PILIH)
      .flatMap((k, i) => {
        const v = new Prisma.Decimal(akhir[i]).sub(awal[i]);
        return v.isZero() ? [] : `${k} ${v}`;
      })
      .join(", ");
  };
  let rt = 0;
  cek(
    "biaya ditambahkan ke total: 6.000 + 500 kembali ke rekening pilihan",
    await bedaPilih(async () => {
      rt = (
        await bebas({
          isi: { otherCost: "500" },
          refund: { ...tunai("6500"), cashAccountId: d.rekening },
        })
      ).id;
    }),
    "REKENING -6500, JUAL_BIAYA 500",
  );
  const rtDok = await prisma.document.findUniqueOrThrow({
    where: { id: rt },
    include: { allocations: { include: { payment: true } } },
  });
  cek(
    "total dan akun kas uang kembali",
    `${rtDok.total} ${rtDok.otherCost} ${rtDok.allocations[0].payment.cashAccountId === d.rekening}`,
    "6500 500 true",
  );
  cek(
    "batal: rekening kembali",
    await bedaPilih(() => tx((t) => voidSalesReturn(t, ctx, rt, "uji"))),
    "REKENING 6500, JUAL_BIAYA -500",
  );
  cek(
    "biaya dibayar terpisah: tidak ikut total, beban dari rekening",
    await bedaPilih(async () => {
      const x = await bebas({
        isi: {
          otherCost: "500",
          accounts: { otherCostSeparate: true, otherCostFromId: d.rekening, otherCostAccountId: d.beban },
        },
        refund: tunai("6000"),
      });
      rt = x.id;
      cek("total retur tanpa biaya terpisah", x.total.toString(), "6000");
    }),
    "REKENING -500, BEBAN 500, RJ_TUNAI -6000",
  );
  await tx((t) => voidSalesReturn(t, ctx, rt, "uji"));

  console.log("-- dari faktur, kelebihannya memotong faktur lain");
  await beli(d, c, "10000");
  const lunas = await jual(d, c, "30000", "30000");
  const [baris] = await prisma.documentLine.findMany({ where: { documentId: lunas.id } });
  const dari = (offsets: object[], refund: MoneyInput | null) =>
    tx((t) =>
      postSalesReturn(
        t,
        ctx,
        parseSalesReturn({
          clientKey: randomUUID(),
          invoiceId: lunas.id,
          lines: [{ sourceLineId: baris.id, qty: "5" }],
          offsets,
          note: "",
        }),
        refund,
      ),
    );
  await tolak("memotong faktur asal dua kali", () => dari([{ documentId: lunas.id, amount: "1" }], null), "otomatis");
  await tolak("potongan terlalu besar", () => dari([{ documentId: f1.id, amount: "15001" }], null), "melebihi nilai");
  const r = await dari(
    [
      { documentId: f2.id, amount: "12000" },
      { documentId: f1.id, amount: "2000" },
    ],
    tunai("1000"),
  );
  cek("15.000 = 14.000 piutang + 1.000 tunai", `${r.total} ${r.offset} ${r.refund}`, "15000 14000 1000");
  cek("piutang dua faktur", `${await sisa(f1.id)} ${await sisa(f2.id)}`, "18000 3000");
  await tx((t) => voidSalesReturn(t, ctx, r.id, "uji"));
  cek("batal", `${await sisa(f1.id)} ${await sisa(f2.id)}`, "20000 15000");
  cek("saldo stok cocok", (await verifyBalances(prisma, [b.id])).length, 0);
  cek("lapisan cocok", (await verifyLayers(prisma, [b.id])).length, 0);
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
