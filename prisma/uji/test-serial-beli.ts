// Uji nomor seri di pembelian (Modul 10): draf belum lengkap, posting, retur sebagian, dan pembatalan.
// Cabang uji UJI10B, dihapus otomatis.   npx tsx prisma/uji/test-serial-beli.ts
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { localDate } from "../../src/lib/core/dates";
import { prisma } from "../../src/lib/core/prisma";
import { parseDraft } from "../../src/lib/purchase/purchase";
import { payableOf, postInvoice, saveInvoice, voidInvoice } from "../../src/lib/purchase/purchase-invoice";
import { postOrder, saveOrder } from "../../src/lib/purchase/purchase-order";
import { loadReturnable, parseReturn, postReturn, voidReturn } from "../../src/lib/purchase/purchase-return";
import { verifySerials } from "../../src/lib/stock/serial";
import { verifyBalances } from "../../src/lib/stock/stock";
import { siapkanKeuangan } from "./uji-keuangan-data";
import { barangBerseri, bersihkan, cek, hitung, nilaiStok, saldo, seri, stok, tolak, tx } from "./uji-stok-data";

const P = "UJI10B";

async function main() {
  const d = await siapkanKeuangan(P);
  const S = await barangBerseri(P);
  const { ctx, akun, gudang } = d.A;
  const isi = (lines: object[]) =>
    parseDraft({
      supplierId: d.supplier,
      warehouseId: gudang[0],
      date: localDate(new Date(), ctx.branch.timezone),
      taxMode: "NONE",
      otherCost: "0",
      lines: lines.map((l) => ({ price: "60000", discount: null, ...l })),
    });
  const simpan = (lines: object[], id: number | null = null, orderId: number | null = null) =>
    tx((t) => saveInvoice(t, ctx, { id, clientKey: randomUUID(), orderId, dueDate: null, input: isi(lines) }));
  const posting = (id: number) => tx((t) => postInvoice(t, ctx, { id, deposit: "0", payment: null }));
  const cocok = async (nama: string) =>
    cek(
      `${nama}: serial = stok, nilai stok = akun persediaan`,
      `${(await verifySerials(prisma, [S.id])).length} ${(await verifyBalances(prisma, [S.id])).length} ${(await nilaiStok(ctx.branch.id)) === (await saldo(ctx.branch.id, akun.ITEM_PERS))}`,
      "0 0 true",
    );

  await tolak(
    "serial pada barang biasa",
    () => simpan([{ itemUnitId: d.barang[0].pcs, qty: "1", serials: ["A"] }]),
    "tidak memakai nomor seri",
  );
  await tolak(
    "serial kembar dalam satu baris",
    () => simpan([{ itemUnitId: S.pcs, qty: "2", serials: ["A", "a"] }]),
    "lebih dari sekali",
  );

  // draf boleh belum lengkap, posting harus lengkap
  const f1 = await simpan([{ itemUnitId: S.dus, qty: "1", serials: ["D1", "D2"] }]);
  await tolak("posting saat serial belum lengkap", () => posting(f1.id), "perlu 5 nomor seri, baru diisi 2");
  cek("faktur tetap draf", (await prisma.document.findUniqueOrThrow({ where: { id: f1.id } })).status, "DRAFT");
  await simpan([{ itemUnitId: S.dus, qty: "1", serials: ["D1", "D2", "D3", "D4", "D5"] }], f1.id);
  await posting(f1.id);
  cek("satu dus = 5 serial", `${await stok(S.id, gudang[0])} ${await seri(S.id, "D5")}`, `5 IN_STOCK ${P}-G1`);
  await cocok("faktur");
  const f2 = await simpan([{ itemUnitId: S.pcs, qty: "1", serials: ["D3"] }]);
  await tolak("serial yang masih ada di stok", () => posting(f2.id), "D3 sudah ada di stok");
  const f3 = await simpan([1, 2].map(() => ({ itemUnitId: S.pcs, qty: "1", serials: ["E1"] })));
  await tolak("serial sama di dua baris satu faktur", () => posting(f3.id), "E1 sudah ada di stok");

  // menerima dari pesanan: pesanan tanpa serial, faktur dengan serial
  const po = await tx((t) =>
    saveOrder(t, ctx, { id: null, clientKey: randomUUID(), input: isi([{ itemUnitId: S.pcs, qty: "3" }]) }),
  );
  await tx((t) => postOrder(t, ctx, po.id));
  const baris = await prisma.documentLine.findFirstOrThrow({ where: { documentId: po.id } });
  const f4 = await simpan(
    [{ itemUnitId: S.pcs, qty: "2", serials: ["P1", "P2"], sourceLineId: baris.id }],
    null,
    po.id,
  );
  await posting(f4.id);
  cek("terima sebagian dari pesanan", await stok(S.id, gudang[0]), 7);

  // retur beli
  const asal = await prisma.documentLine.findFirstOrThrow({ where: { documentId: f1.id } });
  await tolak("retur sebagian satuan besar", () => retur(["D1"], "0.5"), "harus bulat");
  function retur(serials: string[], qty: string, warehouseId = gudang[0], dari = f1.id, baris = asal.id) {
    return tx((t) =>
      postReturn(
        t,
        ctx,
        parseReturn({
          clientKey: randomUUID(),
          invoiceId: dari,
          warehouseId,
          lines: [{ sourceLineId: baris, qty, serials }],
        }),
        null,
      ),
    );
  }
  await tolak("retur tanpa serial", () => retur([], "0.2"), "perlu 1 nomor seri");
  await tolak("retur serial faktur lain", () => retur(["P1"], "0.2"), "P1 bukan dari baris faktur ini");
  await tolak("retur dari gudang lain", () => retur(["D1"], "0.2", gudang[1]), "stok di");
  const r1 = await retur(["D1", "D2"], "0.4");
  cek("retur 2 dari 5", `${await seri(S.id, "D1")} ${await stok(S.id, gudang[0])}`, "RETURNED - 5");
  cek("hutang berkurang", (await payableOf(prisma, f1.id)).balance, "36000");
  cek(
    "sisa serial yang bisa diretur",
    (await loadReturnable(prisma, ctx.branch.id, f1.id)).lines[0].serials.join(),
    "D3,D4,D5",
  );
  await tolak("retur serial yang sama dua kali", () => retur(["D1"], "0.2"), "sudah diretur");
  await cocok("retur");
  await tx((t) => voidReturn(t, ctx, r1.id, "uji batal"));
  cek("batal retur", await seri(S.id, "D1"), await seri(S.id, "D3"));
  await cocok("batal retur");

  // batal faktur
  await tx((t) => voidInvoice(t, ctx, f1.id, "uji batal"));
  cek("batal faktur", `${await seri(S.id, "D1")} ${await stok(S.id, gudang[0])}`, "CANCELLED - 2");
  await cocok("batal faktur");
}

main()
  .finally(() => bersihkan(P))
  .then(() => console.log(hitung.gagal ? `${hitung.gagal} GAGAL` : "SEMUA LULUS"))
  .finally(() => prisma.$disconnect());
