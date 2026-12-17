// Kejadian penjualan back office untuk prisma/data-transaksi.ts: pesanan, faktur, pengiriman, retur, dan pembatalan.
import { parseSalesDraft } from "../../src/lib/sales/sales";
import {
  parseSaleMoney,
  postSalesInvoice,
  saveSalesInvoice,
  voidSalesInvoice,
} from "../../src/lib/sales/sales-invoice";
import { moveSalesDeposit, postSalesOrder, saveSalesOrder } from "../../src/lib/sales/sales-order";
import {
  loadSold,
  parseFreeSalesReturn,
  parseSalesReturn,
  postFreeSalesReturn,
  postSalesReturn,
  quoteSalesReturn,
} from "../../src/lib/sales/sales-return";
import { BARANG } from "./barang";
import { acak, antara, campur, peluang, pilih } from "./jam";
import {
  coba,
  D,
  fakturTerakhir,
  hariIni,
  kunci,
  nilai,
  sisaPesanan,
  stok,
  T,
  tambahHari,
  transfer,
  tunai,
  tx,
  type Cabang,
} from "./toko";

const PEMBELI = [
  ["CTHP4", "CTHP5", "CTHP6", "CTHP7", "CTHP8", "CTHP9", "CTHP3"],
  ["CTHP4", "CTHP8", "CTHP9"],
  ["CTHP10", "CTHP11"],
];
export type PesananJual = { c: Cabang; id: number; tiba: number; dp: number; kode: string; pajak: boolean };
export const dikirim: PesananJual[] = [];

const ctx = (c: Cabang) => ({ branch: c.branch, userId: T.orang.admin, canPrice: true });
const isian = (c: Cabang, kode: string, lines: object[], pajak: boolean, lain: object = {}) => {
  const { id, salespersonId } = T.pelanggan[kode];
  return parseSalesDraft({
    customerId: id,
    warehouseId: c.gudang,
    date: hariIni(c),
    lines,
    discount: "",
    otherCost: "0",
    taxMode: pajak ? "EXCLUDE" : "NONE",
    taxRate: "11",
    note: "",
    sales: salespersonId ? [salespersonId] : [],
    ...lain,
  });
};
/** Beberapa barang yang stoknya cukup, paling banyak sepertiga stoknya. */
async function pilihan(c: Cabang, maks = 6) {
  const sisa = await stok(c.gudang);
  return campur(BARANG.filter((x) => !x.serial && x.laku >= 4))
    .map((x) => {
      const ada = Math.floor((sisa.get(T.item[x.kode].id) ?? 0) / 3);
      return { itemUnitId: T.item[x.kode].pcs, qty: Math.min(ada, antara(6, c.nomor === 0 ? 30 : 14)) };
    })
    .filter((l) => l.qty >= 5)
    .slice(0, antara(Math.min(2, maks), maks))
    .map((l) => ({ ...l, qty: String(l.qty) }));
}

async function pesan(c: Cabang, hari: number, kode: string, lines: object[], pajak: boolean) {
  const p = await coba("pesanan jual", () =>
    tx(async (t) => {
      const input = isian(c, kode, lines, pajak);
      const deliveryDate = tambahHari(hariIni(c), 2);
      const d = await saveSalesOrder(t, ctx(c), { id: null, clientKey: kunci(), deliveryDate, input });
      await postSalesOrder(t, ctx(c), d.id);
      const { total } = await t.document.findUniqueOrThrow({ where: { id: d.id } });
      const dp = peluang(0.5) ? Math.floor(Number(total) / 3 / 50_000) * 50_000 : 0;
      if (dp) await moveSalesDeposit(t, ctx(c), { id: d.id, kind: "PAY", money: transfer(dp), seenBalance: "0" });
      return { c, id: d.id, tiba: hari + antara(1, 2), dp, kode, pajak };
    }),
  );
  if (p) dikirim.push(p);
}

export async function jual(c: Cabang, hari: number) {
  const kode = pilih(PEMBELI[c.nomor]);
  const lines = await pilihan(c);
  if (!lines.length) return;
  const pajak = c.nomor === 0 && !!T.pelanggan[kode].taxNumber;
  if (peluang(0.35)) return pesan(c, hari, kode, lines, pajak);
  const biaya = peluang(0.2)
    ? { otherCost: "20000", note: "Ongkos kirim" }
    : peluang(0.1)
      ? { storeCost: "10000" }
      : {};
  await coba("faktur jual", () =>
    tx(async (t) => {
      const input = isian(c, kode, lines, pajak, biaya);
      const d = await saveSalesInvoice(t, ctx(c), {
        id: null,
        clientKey: kunci(),
        orderId: null,
        dueDate: null,
        input,
      });
      const { total } = await t.document.findUniqueOrThrow({ where: { id: d.id } });
      const x = acak();
      const bankId = T.bank1.id;
      const lunas = [{ method: "TRANSFER", bankId, amount: nilai(total) }];
      const campuran = [
        { method: "CASH", amount: "100000" },
        { method: "DEBIT_CARD", bankId, amount: "100000", reference: "EDC" },
      ];
      const payment = x < 0.2 ? parseSaleMoney(lunas) : x < 0.3 && total.gt(200_000) ? parseSaleMoney(campuran) : null;
      await postSalesInvoice(t, ctx(c), { id: d.id, deposit: "0", payment, overrideCredit: false });
    }),
  );
}

/** Kirim barang satu pesanan, seluruhnya atau separuhnya, sebanyak stok yang ada. */
export async function antar(p: PesananJual, sebagian: boolean) {
  const ada = await stok(p.c.gudang);
  const lines = (await sisaPesanan(p.id))
    .map(({ l, sisa }) => {
      const mau = sebagian ? sisa.div(2).ceil() : sisa;
      return { itemUnitId: l.itemUnitId, sourceLineId: l.id, qty: D.min(mau, Math.floor(ada.get(l.itemId) ?? 0)) };
    })
    .filter((l) => l.qty.gt(0))
    .map((l) => ({ ...l, qty: l.qty.toString() }));
  if (!lines.length) return;
  const r = await coba("faktur jual", () =>
    tx(async (t) => {
      const input = isian(p.c, p.kode, lines, p.pajak);
      const isi = { id: null, clientKey: kunci(), orderId: p.id, dueDate: null, input };
      const d = await saveSalesInvoice(t, ctx(p.c), isi);
      const { total } = await t.document.findUniqueOrThrow({ where: { id: d.id } });
      const dp = D.min(p.dp, total);
      await postSalesInvoice(t, ctx(p.c), { id: d.id, deposit: nilai(dp), payment: null, overrideCredit: false });
      return dp;
    }),
  );
  if (r) p.dp -= Number(r);
}

export async function returFaktur(c: Cabang) {
  const f = await fakturTerakhir(c, "SALE");
  if (!f) return;
  await coba("retur faktur jual", () =>
    tx(async (t) => {
      const lines = [{ sourceLineId: f.lines[0].id, qty: "2" }];
      const isi = parseSalesReturn({ clientKey: kunci(), invoiceId: f.id, lines, note: "Barang penyok" });
      const { refund } = quoteSalesReturn(await loadSold(t, c.branch.id, f.id), isi.lines);
      await postSalesReturn(t, ctx(c), isi, refund.gt(0) ? tunai(refund) : null);
    }),
  );
}
export const returJualBebas = (c: Cabang) =>
  coba("retur jual tanpa faktur", () => {
    const isi = parseFreeSalesReturn({
      clientKey: kunci(),
      customerId: T.pelanggan.CTHP12.id,
      warehouseId: c.gudang,
      date: hariIni(c),
      taxMode: "NONE",
      otherCost: "0",
      offsets: [],
      note: "Struk hilang",
      lines: [{ itemUnitId: T.item.CTH130.pcs, qty: "1", price: "25000", discount: "0" }],
    });
    return tx((t) => postFreeSalesReturn(t, ctx(c), isi, tunai(25_000)));
  });
export const batalFakturJual = (c: Cabang) =>
  coba("batal faktur jual", async () => {
    const input = isian(c, "CTHP6", await pilihan(c, 2), true);
    await tx(async (t) => {
      const d = await saveSalesInvoice(t, ctx(c), {
        id: null,
        clientKey: kunci(),
        orderId: null,
        dueDate: null,
        input,
      });
      await postSalesInvoice(t, ctx(c), { id: d.id, deposit: "0", payment: null, overrideCredit: false });
      await voidSalesInvoice(t, ctx(c), d.id, "Salah pelanggan");
    });
  });

/** Sisa pekerjaan hari ini: draf faktur, dan pesanan ber-DP yang belum dikirim. */
export async function penjualanBelumSelesai(c: Cabang) {
  const a = isian(c, "CTHP9", await pilihan(c), true);
  await coba("draf faktur jual", () =>
    tx((t) => saveSalesInvoice(t, ctx(c), { id: null, clientKey: kunci(), orderId: null, dueDate: null, input: a })),
  );
  const input = isian(c, "CTHP8", await pilihan(c), true);
  await coba("pesanan jual menunggu dikirim", () =>
    tx(async (t) => {
      const deliveryDate = tambahHari(hariIni(c), 1);
      const d = await saveSalesOrder(t, ctx(c), { id: null, clientKey: kunci(), deliveryDate, input });
      await postSalesOrder(t, ctx(c), d.id);
      const { total } = await t.document.findUniqueOrThrow({ where: { id: d.id } });
      const money = tunai(D.min(200_000, total));
      await moveSalesDeposit(t, ctx(c), { id: d.id, kind: "PAY", money, seenBalance: "0" });
    }),
  );
}
