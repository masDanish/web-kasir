// Kejadian pembelian untuk prisma/data-transaksi.ts: belanja mingguan, penerimaan pesanan, retur, dan pembatalan.
import { parseDraft } from "../../src/lib/purchase/purchase";
import { postInvoice, saveInvoice, voidInvoice } from "../../src/lib/purchase/purchase-invoice";
import { moveDeposit, postOrder, saveOrder } from "../../src/lib/purchase/purchase-order";
import {
  loadReturnable,
  parseFreeReturn,
  parseReturn,
  postFreeReturn,
  postReturn,
  quoteReturn,
} from "../../src/lib/purchase/purchase-return";
import { BARANG } from "./barang";
import { acak, antara, peluang } from "./jam";
import {
  BERSERI,
  coba,
  D,
  fakturTerakhir,
  hariIni,
  kunci,
  nilai,
  seriBaru,
  sisaPesanan,
  stok,
  T,
  tambahHari,
  transfer,
  tunai,
  tx,
  type Cabang,
} from "./toko";

type Baris = { kode: string; itemUnitId: number; qty: string; price: string; discount?: string };
export type PesananBeli = { c: Cabang; id: number; supplierId: number; tiba: number; dp: number; pajak: boolean };
export const ditunggu: PesananBeli[] = [];

const ctx = (c: Cabang) => ({ branch: c.branch, userId: T.orang.gudang });
const isian = (c: Cabang, supplierId: number, lines: object[], pajak: boolean, lain: object = {}) =>
  parseDraft({
    supplierId,
    warehouseId: c.gudang,
    date: hariIni(c),
    lines,
    discount: "",
    otherCost: "0",
    note: "",
    taxMode: pajak ? "EXCLUDE" : "NONE",
    taxRate: "11",
    ...lain,
  });

/** Barang datang untuk satu pesanan. true = baru sebagian, sisanya menyusul. */
export async function terimaPesanan(p: PesananBeli, sebagian: boolean): Promise<boolean> {
  const baris = await sisaPesanan(p.id);
  if (!baris.length) return false;
  const lines = baris.map(({ l, sisa }) => {
    const qty = sebagian ? D.max(sisa.div(2).floor(), 1) : sisa;
    return {
      itemUnitId: l.itemUnitId,
      qty: qty.toString(),
      price: nilai(l.price),
      discount: l.discount ?? "",
      sourceLineId: l.id,
      ...(l.item.useSerial && { serials: seriBaru(l.item.code, Number(qty)) }),
    };
  });
  const r = await coba("faktur beli", () =>
    tx(async (t) => {
      const input = isian(p.c, p.supplierId, lines, p.pajak);
      const d = await saveInvoice(t, ctx(p.c), { id: null, clientKey: kunci(), orderId: p.id, dueDate: null, input });
      const { total } = await t.document.findUniqueOrThrow({ where: { id: d.id } });
      const dp = D.min(p.dp, total);
      await postInvoice(t, ctx(p.c), { id: d.id, deposit: nilai(dp), payment: null });
      return dp;
    }),
  );
  if (r) p.dp -= Number(r);
  return r !== null && sebagian;
}

/** Barang yang menipis, dikelompokkan menurut supplier utamanya. */
async function daftarBelanja(c: Cabang, denganSeri: boolean) {
  const sisa = await stok(c.gudang);
  const skala = [1, 0.55, 0.45][c.nomor];
  const hasil = new Map<string, Baris[]>();
  const tambah = (p: string, l: Baris) => hasil.set(p, [...(hasil.get(p) ?? []), l]);
  for (const x of BARANG) {
    const butuh = Math.round(x.laku * 16 * skala);
    if (x.serial || (sisa.get(T.item[x.kode].id) ?? 0) > butuh * 0.6) continue;
    const harga = Math.round((x.modal * (0.98 + acak() * 0.05)) / 50) * 50;
    const { pcs, dus } = T.item[x.kode];
    const discount = peluang(0.15) ? "2" : "";
    if (dus && x.isi) {
      const qty = String(Math.max(1, Math.round(butuh / x.isi)));
      tambah(x.pemasok, { kode: x.kode, itemUnitId: dus, qty, price: nilai(harga * x.isi), discount });
    } else tambah(x.pemasok, { kode: x.kode, itemUnitId: pcs, qty: String(butuh), price: nilai(harga), discount });
  }
  if (denganSeri)
    for (const kode of BERSERI) {
      if ((sisa.get(T.item[kode].id) ?? 0) >= 4) continue;
      const price = nilai(BARANG.find((x) => x.kode === kode)?.modal ?? 140_000);
      tambah("CTHV7", { kode, itemUnitId: T.item[kode].pcs, qty: c.nomor === 0 ? "6" : "3", price });
    }
  return hasil;
}

export async function belanja(c: Cabang, hari: number, denganSeri: boolean) {
  for (const [kodePemasok, lines] of await daftarBelanja(c, denganSeri)) {
    const supplierId = T.pemasok[kodePemasok];
    const pajak = c.nomor === 0 && kodePemasok === "CTHV6";
    if (peluang(0.45)) {
      const p = await coba("pesanan beli", () =>
        tx(async (t) => {
          const input = isian(c, supplierId, lines, pajak);
          const deliveryDate = tambahHari(hariIni(c), 2);
          const d = await saveOrder(t, ctx(c), { id: null, clientKey: kunci(), deliveryDate, input });
          await postOrder(t, ctx(c), d.id);
          const { total } = await t.document.findUniqueOrThrow({ where: { id: d.id } });
          const dp = peluang(0.4) ? Math.floor(Number(total) / 4 / 50_000) * 50_000 : 0;
          if (dp) await moveDeposit(t, ctx(c), { id: d.id, kind: "PAY", money: transfer(dp), seenBalance: "0" });
          return { c, id: d.id, supplierId, tiba: hari + antara(1, 3), dp, pajak };
        }),
      );
      if (p) ditunggu.push(p);
      continue;
    }
    const isi = lines.map((l) => (BERSERI.includes(l.kode) ? { ...l, serials: seriBaru(l.kode, Number(l.qty)) } : l));
    const ongkir = peluang(0.25) ? { otherCost: "25000", note: "Ongkos kirim" } : {};
    await coba("faktur beli", () =>
      tx(async (t) => {
        const input = isian(c, supplierId, isi, pajak, ongkir);
        const d = await saveInvoice(t, ctx(c), { id: null, clientKey: kunci(), orderId: null, dueDate: null, input });
        const { total } = await t.document.findUniqueOrThrow({ where: { id: d.id } });
        const x = acak();
        const separuh = total.div(2000).floor().mul(1000);
        const payment = x < 0.2 ? transfer(total) : x < 0.3 && separuh.gt(0) ? transfer(separuh) : null;
        await postInvoice(t, ctx(c), { id: d.id, deposit: "0", payment });
      }),
    );
  }
}

export async function returBeli(c: Cabang) {
  const f = await fakturTerakhir(c, "PURCHASE");
  const l = f?.lines.find((x) => !x.item.useSerial);
  if (!f || !l) return;
  await coba("retur beli", () =>
    tx(async (t) => {
      const lines = [{ sourceLineId: l.id, qty: "1" }];
      const note = "Kedaluwarsa dekat";
      const isi = parseReturn({ clientKey: kunci(), invoiceId: f.id, warehouseId: f.warehouseId, lines, note });
      const { refund } = quoteReturn(await loadReturnable(t, c.branch.id, f.id), isi.lines);
      await postReturn(t, ctx(c), isi, refund.gt(0) ? tunai(refund) : null);
    }),
  );
}
export const returBeliBebas = (c: Cabang) =>
  coba("retur beli tanpa faktur", () => {
    const lines = [{ itemUnitId: T.item.CTH103.pcs, qty: "4", price: "5400.00" }];
    const isi = parseFreeReturn({
      clientKey: kunci(),
      supplierId: T.pemasok.CTHV3,
      warehouseId: c.gudang,
      date: hariIni(c),
      discount: "",
      otherCost: "0",
      taxMode: "NONE",
      offsets: [],
      note: "Stok lama",
      lines,
    });
    return tx((t) => postFreeReturn(t, ctx(c), isi, tunai(21_600)));
  });
export const batalFakturBeli = (c: Cabang) =>
  coba("batal faktur beli", () =>
    tx(async (t) => {
      const input = isian(c, T.pemasok.CTHV5, [{ itemUnitId: T.item.CTH118.pcs, qty: "20", price: "6900" }], false);
      const d = await saveInvoice(t, ctx(c), { id: null, clientKey: kunci(), orderId: null, dueDate: null, input });
      await postInvoice(t, ctx(c), { id: d.id, deposit: "0", payment: null });
      await voidInvoice(t, ctx(c), d.id, "Faktur dobel");
    }),
  );

/** Sisa pekerjaan hari ini: draf pesanan, pesanan yang menunggu barang, dan draf faktur. */
export async function pembelianBelumSelesai(c: Cabang) {
  const { item, pemasok } = T;
  const a = isian(c, pemasok.CTHV4, [{ itemUnitId: item.CTH107.dus, qty: "5", price: "194400" }], false);
  await coba("draf pesanan beli", () => tx((t) => saveOrder(t, ctx(c), { id: null, clientKey: kunci(), input: a })));
  const lines = [
    { itemUnitId: item.CTH132.pcs, qty: "4", price: "236000" },
    { itemUnitId: item.CTH130.pcs, qty: "40", price: "17800" },
  ];
  const b = isian(c, pemasok.CTHV7, lines, false);
  await coba("pesanan beli menunggu barang", () =>
    tx(async (t) => {
      const deliveryDate = tambahHari(hariIni(c), 2);
      const d = await saveOrder(t, ctx(c), { id: null, clientKey: kunci(), deliveryDate, input: b });
      await postOrder(t, ctx(c), d.id);
      await moveDeposit(t, ctx(c), { id: d.id, kind: "PAY", money: transfer(500_000), seenBalance: "0" });
    }),
  );
  const input = isian(c, pemasok.CTHV5, [{ itemUnitId: item.CTH115.dus, qty: "3", price: "172000" }], false);
  await coba("draf faktur beli", () =>
    tx((t) => saveInvoice(t, ctx(c), { id: null, clientKey: kunci(), orderId: null, dueDate: null, input })),
  );
}
