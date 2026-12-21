// Uji laporan pembelian (Modul 11): nilai dihitung manual, pembatalan lintas bulan, batas hari, dan kecocokan dengan buku besar.
//   npx tsx prisma/uji/test-laporan-beli.ts
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { prisma } from "../../src/lib/core/prisma";
import { parseDraft, type PurchaseCtx } from "../../src/lib/purchase/purchase";
import { postInvoice, saveInvoice, voidInvoice } from "../../src/lib/purchase/purchase-invoice";
import { moveDeposit, postOrder, saveOrder, voidOrder } from "../../src/lib/purchase/purchase-order";
import { loadReturnable, parseReturn, postReturn, quoteReturn } from "../../src/lib/purchase/purchase-return";
import { duaBulan, konteks, laporanBeliTidakCocok, lapor } from "./periksa-laporan";
import { beli, siapkanKeuangan } from "./uji-keuangan-data";
import { bersihkan, cek, hitung, tx } from "./uji-stok-data";

const P = "UJILB";
const uang = (amount: string) => ({ method: "CASH" as const, bankId: null, reference: null, amount });

async function main() {
  await bersihkan(P);
  const d = await siapkanKeuangan(P);
  const ctx: PurchaseCtx = d.A.ctx;
  const { ini, awalIni, akhirLalu, awalLalu } = duaBulan(ctx.branch.timezone);
  const isi = (x: object) =>
    parseDraft({ supplierId: d.supplier, warehouseId: d.A.gudang[0], date: akhirLalu, otherCost: "0", ...x });
  const faktur = (x: object, y: { deposit?: string; paid?: string; orderId?: number } = {}) =>
    tx(async (t) => {
      const f = await saveInvoice(t, ctx, {
        id: null,
        clientKey: randomUUID(),
        orderId: y.orderId ?? null,
        dueDate: null,
        input: isi(x),
      });
      await postInvoice(t, ctx, { id: f.id, deposit: y.deposit ?? "0", payment: y.paid ? uang(y.paid) : null });
      return f;
    });

  // bulan lalu: 10 x 1.000 (diskon baris 10%) + 1 dus x 5.000 = 14.000; diskon nota 10% = 12.600; pajak 11% = 1.386; biaya 500
  const f1 = await faktur(
    {
      taxMode: "EXCLUDE",
      taxRate: "11",
      discount: "10",
      otherCost: "500",
      lines: [
        { itemUnitId: d.barang[0].pcs, qty: "10", price: "1000", discount: "10" },
        { itemUnitId: d.barang[1].dus, qty: "1", price: "5000", discount: null },
      ],
    },
    { paid: "4486" },
  );
  // bulan lalu: pajak termasuk harga, 11.100 berisi pajak 1.100
  const f2 = await faktur({
    taxMode: "INCLUDE",
    taxRate: "11",
    lines: [{ itemUnitId: d.barang[2].pcs, qty: "10", price: "1110", discount: null }],
  });
  const lalu = () => konteks([ctx.branch.id], awalLalu, akhirLalu);
  const kini = () => konteks([ctx.branch.id], awalIni, ini);
  const ringkas = async (c: Awaited<ReturnType<typeof konteks>>) => {
    const { n, total: t } = await lapor("pembelian", "pembelian", c);
    return [
      n,
      ...["Potongan nota", "Nilai barang", "Pajak", "Biaya lain", "Total", "Dibayar", "Hutang"].map((k) => t[k]),
    ].join("/");
  };
  // f1 14.486 (dibayar 4.486), f2 11.100
  const harapan = "2/1400/22600/2486/500/25586/4486/21100";
  cek("bulan lalu: baris/potongan/barang/pajak/biaya/total/dibayar/hutang", await ringkas(await lalu()), harapan);
  cek("bulan ini masih kosong", await ringkas(await kini()), "0/0/0/0/0/0/0/0");
  const r1 = await lapor("pembelian", "pembelian-rincian", await lalu());
  cek(
    "rincian: nilai bersih tiap barang",
    r1.baris.map((b) => `${b["Kode barang"]!.slice(-1)} ${b.Jumlah} ${b["Nilai bersih"]}`).join(", "),
    "A 10.0000 8100.00, B 1.0000 4500.00, C 10.0000 10000.00",
  );
  cek("tanggal dokumen di hari terakhir bulan lalu", [...new Set(r1.baris.map((b) => b.Tanggal))].join(), akhirLalu);

  // dibatalkan bulan ini: bulan lalu tidak berubah, bulan ini berisi baris minus
  await tx((t) => voidInvoice(t, ctx, f2.id, "salah supplier"));
  cek("setelah batal, bulan lalu tetap", await ringkas(await lalu()), harapan);
  cek("setelah batal, bulan ini minus", await ringkas(await kini()), "1/0/-10000/-1100/0/-11100/0/-11100");
  const b = await lapor("pembelian", "pembelian", await kini());
  cek("baris pembatalan", `${b.rows[0].tone} ${b.baris[0].Keterangan}`, "minus Batal: salah supplier");
  cek(
    "gabungan dua bulan saling meniadakan",
    (await ringkas(await konteks([ctx.branch.id], awalLalu, ini))).split("/")[5],
    "14486",
  );

  // retur bulan ini: 4 pcs dari f1, setelah diskon 8.100 / 10 x 4 = 3.240 + pajak 356,40
  const sumber = await tx((t) => loadReturnable(t, ctx.branch.id, f1.id));
  const barisRetur = [{ sourceLineId: sumber.lines[0].id, qty: "4" }];
  const q = quoteReturn(sumber, barisRetur);
  const { refund } = q;
  await tx((t) =>
    postReturn(
      t,
      ctx,
      parseReturn({ invoiceId: f1.id, warehouseId: d.A.gudang[0], clientKey: randomUUID(), lines: barisRetur }),
      refund.isZero() ? null : uang(refund.toFixed(2)),
    ),
  );
  const rt = await lapor("pembelian", "retur", await kini());
  cek(
    "retur: barang/pajak/total/potong hutang",
    ["Nilai barang", "Pajak", "Total", "Potong hutang"].map((k) => rt.total[k]).join("/"),
    "3240/356.4/3596.4/3596.4",
  );
  cek("retur: dari faktur", rt.baris[0].Dari, f1.number);

  // pesanan: 10 pcs x 2.000 dengan DP 5.000, diterima 4
  const pesan = (qty: string) =>
    tx(async (t) => {
      const o = await saveOrder(t, ctx, {
        id: null,
        clientKey: randomUUID(),
        input: isi({
          date: ini,
          taxMode: "NONE",
          lines: [{ itemUnitId: d.barang[0].pcs, qty, price: "2000", discount: null }],
        }),
      });
      await postOrder(t, ctx, o.id);
      return o;
    });
  const o1 = await pesan("10");
  const o2 = await pesan("3");
  await tx((t) => moveDeposit(t, ctx, { id: o1.id, kind: "PAY", money: uang("5000"), seenBalance: "0" }));
  const src = await prisma.documentLine.findFirstOrThrow({ where: { documentId: o1.id } });
  const f3 = await faktur(
    {
      date: ini,
      taxMode: "NONE",
      lines: [{ itemUnitId: d.barang[0].pcs, qty: "4", price: "2000", discount: null, sourceLineId: src.id }],
    },
    { orderId: o1.id, deposit: "3000" },
  );
  await tx((t) => voidOrder(t, ctx, o2.id, "tidak jadi"));
  const ps = await lapor("pembelian", "pesanan", await kini());
  cek(
    "pesanan: total/diterima/sisa/DP/status",
    ps.baris
      .map((x) =>
        [x.Nomor === o1.number, x.Total, x["Nilai diterima"], x["Nilai sisa"], x["Sisa DP"], x.Status].join("/"),
      )
      .join(", "),
    "true/20000.00/8000.00/12000.00/2000.00/Diterima sebagian",
  );
  const c = await kini();
  cek(
    "pesanan batal hanya lewat status",
    (await lapor("pembelian", "pesanan", { ...c, values: { status: "VOID" } })).baris[0]?.Nomor,
    o2.number,
  );
  await tx((t) => voidInvoice(t, ctx, f3.id, "salah"));
  cek(
    "faktur batal: DP dan jumlah pesanan kembali",
    (await lapor("pembelian", "pesanan", c)).baris.map((x) => `${x["Sisa DP"]}/${x.Status}`).join(),
    "5000.00/Belum diterima",
  );

  // cabang lain dan saringan
  await beli(d, d.B, "7000");
  const dua = await konteks([ctx.branch.id, d.B.ctx.branch.id], awalIni, ini);
  cek(
    "cabang lain tidak ikut",
    (await lapor("pembelian", "pembelian", c)).baris.some((x) => x.Total === "7000.00"),
    false,
  );
  const g = await lapor("pembelian", "pembelian", dua);
  cek(
    "gabungan cabang ikut",
    g.baris.some((x) => x.Total === "7000.00"),
    true,
  );
  cek("tautan hanya untuk cabang aktif", g.rows.filter((r) => !r.href).length, 1);
  const saring = async (values: Record<string, string>) =>
    (await lapor("pembelian", "pembelian-rincian", { ...(await lalu()), values })).n;
  cek(
    "saringan: nomor, supplier, barang, gudang lain",
    [
      await saring({ nomor: f1.number }),
      await saring({ pihak: "tidak ada" }),
      await saring({ barang: `${P}-C` }),
      await saring({ gudang: String(d.A.gudang[1] ?? d.B.gudang[0]) }),
    ].join("/"),
    "2/0/1/0",
  );
  const lain = await prisma.user.findFirstOrThrow({ where: { id: { not: ctx.userId } }, select: { id: true } });
  cek(
    "saringan pembuat: pembuat faktur, pengguna lain",
    `${await saring({ pembuat: String(ctx.userId) })}/${await saring({ pembuat: String(lain.id) })}`,
    `${await saring({})}/0`,
  );
  const perItem = async (values: Record<string, string>) =>
    (await lapor("pembelian", "per-item", { ...(await lalu()), values })).n;
  cek(
    "saringan tipe barang: semua, barang, jasa",
    `${await perItem({})}/${await perItem({ tipe: "GOODS" })}/${await perItem({ tipe: "SERVICE" })}`,
    `${await perItem({})}/${await perItem({})}/0`,
  );
  const harian = await lapor("pembelian", "harian", await lalu());
  cek(
    "harian: satu baris di hari faktur",
    `${harian.n} ${harian.baris[0]?.Tanggal} ${harian.baris[0]?.["Jumlah faktur"]}`,
    `1 ${akhirLalu} 2`,
  );

  for (const [nama, x] of [
    ["bulan lalu", await lalu()],
    ["bulan ini", await kini()],
    ["dua cabang", await konteks([ctx.branch.id, d.B.ctx.branch.id], awalLalu, ini)],
  ] as const)
    cek(`${nama}: laporan = buku besar`, (await laporanBeliTidakCocok(x)).join("; "), "");
}

main()
  .catch((e) => {
    hitung.gagal++;
    console.error(e);
  })
  .finally(async () => {
    await bersihkan(P).catch((e) => {
      hitung.gagal++;
      console.error(e);
    });
    console.log(hitung.gagal ? `${hitung.gagal} GAGAL` : "SEMUA LULUS");
    process.exitCode = hitung.gagal ? 1 : 0;
    await prisma.$disconnect();
  });
