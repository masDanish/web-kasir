// Kejadian kasir untuk prisma/data-transaksi.ts: shift, nota, tahan, batal, dan retur nota.
import { prisma } from "../../src/lib/core/prisma";
import { pointBalance } from "../../src/lib/points/points";
import { holdSale, parseHold } from "../../src/lib/pos/pos-held";
import { parseCart, priceCart } from "../../src/lib/pos/pos-pricing";
import { parseSale, postSale } from "../../src/lib/pos/pos-sale";
import { voidSale } from "../../src/lib/pos/pos-void";
import { addDrawerEntry, closeShift, openShift, shiftSummary } from "../../src/lib/pos/shift";
import { loadSold, parseSalesReturn, postSalesReturn, quoteSalesReturn } from "../../src/lib/sales/sales-return";
import { BARANG } from "./barang";
import { acak, antara, kini, peluang, pilih } from "./jam";
import { BERSERI, coba, D, kunci, nilai, stok, T, tunai, tx, type Cabang, type Dec } from "./toko";

const LAMA = ["CTH001", "CTH002", "CTH003", "CTH004", "CTH005", "CTH006", "CTH007", "CTH008", "CTH010"];
const SERING = BARANG.filter((x) => !x.serial).flatMap((x) => Array<string>(x.laku).fill(x.kode));
export const PERORANGAN = ["CTHP2", "CTHP12", "CTHP13", "CTHP14", "CTHP15", "CTHP1", "CTHP7"];
/** id nota hari ini tiap cabang (menurut nomor cabang), dikosongkan tiap pagi */
export const notaHariIni = new Map<number, number[]>();

async function keranjang(c: Cabang, maks: number) {
  const sisa = await stok(c.gudang);
  const lamaBoleh = T.saldoLama !== null && c === T.pusat && kini() > T.saldoLama;
  const boleh = lamaBoleh ? [...SERING, ...LAMA, ...LAMA, ...LAMA] : SERING;
  const kode = new Set<string>();
  for (let i = antara(1, maks); i > 0; i--) kode.add(pilih(boleh));
  const baris: { itemUnitId: number; qty: string; serials?: string[] }[] = [];
  for (const k of kode) {
    const qty = Math.min(Math.floor(sisa.get(T.item[k].id) ?? 0), pilih([1, 1, 1, 2, 2, 3, 4]));
    if (qty > 0) baris.push({ itemUnitId: T.item[k].pcs, qty: String(qty) });
  }
  if (peluang(0.04)) {
    const k = pilih(BERSERI);
    const sn = await prisma.itemSerial.findFirst({
      where: { itemId: T.item[k].id, warehouseId: c.gudang },
      orderBy: { id: "asc" },
    });
    if (sn) baris.push({ itemUnitId: T.item[k].pcs, qty: "1", serials: [sn.serialNo] });
  }
  if (peluang(0.04)) baris.push({ itemUnitId: T.item.CTH011.pcs, qty: "1" });
  return baris;
}

/** Cara bayar acak untuk sisa yang harus dilunasi. Uang tunai dibulatkan ke atas, jadi ada kembalian. */
function caraBayar(sisa: Dec): object[] {
  const uang = (n: Dec) => {
    const pecahan = pilih([1000, 5000, 10_000, 50_000]);
    return { method: "CASH", amount: nilai(Math.ceil(Number(n) / pecahan) * pecahan) };
  };
  const bank = (method: string, n: Dec) => ({
    method,
    bankId: method === "QRIS" ? T.bank2.id : T.bank1.id,
    amount: nilai(n),
    reference: String(antara(100000, 999999)),
  });
  const x = acak();
  if (x < 0.6) return [uang(sisa)];
  if (x < 0.78) return [bank("QRIS", sisa)];
  if (x < 0.86) return [bank("DEBIT_CARD", sisa)];
  if (x < 0.9) return [bank("TRANSFER", sisa)];
  if (x < 0.95) return [{ method: "EMONEY", eMoneyId: T.dompet.id, amount: nilai(sisa) }];
  if (x < 0.98 || sisa.lt(20_000)) return [bank("CREDIT_CARD", sisa)];
  return [bank("QRIS", new D(10_000)), uang(sisa.sub(10_000))];
}

export async function nota(c: Cabang) {
  const lines = await keranjang(c, 5);
  if (!lines.length) return;
  const customerId = peluang(0.45) ? T.pelanggan[pilih(PERORANGAN)].id : null;
  const sales = peluang(0.3) ? [T.sales[pilih(["CTHS1", "CTHS4", "CTHS5", "CTHS7", "CTHS8"])]] : [];
  const poin = customerId && peluang(0.12) ? Math.min(100, await pointBalance(prisma, customerId)) : 0;
  const r = await coba("nota kasir", () =>
    tx(async (t) => {
      const { total } = await priceCart(t, parseCart({ customerId, lines }), {
        timezone: c.branch.timezone,
        at: new Date(),
        canDiscount: false,
        taxMode: "NONE",
        taxRate: "0",
        round: true,
      });
      const pakaiPoin = poin >= 20 && total.gt(poin * 100);
      const payments = pakaiPoin
        ? [{ method: "POINT", points: poin }, ...caraBayar(total.sub(poin * 100))]
        : caraBayar(total);
      return postSale(
        t,
        { branch: c.branch, userId: c.kasir, canDiscount: false },
        parseSale({
          clientKey: kunci(),
          warehouseId: c.gudang,
          customerId,
          lines,
          sales,
          expectedTotal: nilai(total),
          payments,
        }),
      );
    }),
  );
  if (r) notaHariIni.set(c.nomor, [...(notaHariIni.get(c.nomor) ?? []), r.documentId]);
}

export const bukaShift = (c: Cabang) =>
  coba("buka shift", () =>
    tx(async (t) => {
      const openingCash = new D(c.nomor === 0 ? 300_000 : 200_000);
      const s = await openShift(t, { branchId: c.branch.id, userId: c.kasir, openingCash });
      await t.cashierShift.update({ where: { id: s.id }, data: { openedAt: new Date() } });
    }),
  );
export const kasLaci = (c: Cabang) =>
  coba("kas keluar laci", () =>
    tx(async (t) => {
      const e = await addDrawerEntry(t, {
        branchId: c.branch.id,
        userId: c.kasir,
        kind: "OUT",
        amount: new D(pilih([15_000, 20_000, 35_000])),
        takenBy: "Petugas toko",
        note: pilih(["Beli galon air", "Parkir dan kebersihan", "Beli plastik"]),
      });
      await t.cashDrawerEntry.update({ where: { id: e.id }, data: { date: new Date() } });
    }),
  );
export const tutupShift = (c: Cabang) =>
  coba("tutup shift", () =>
    tx(async (t) => {
      const s = await t.cashierShift.findFirstOrThrow({
        where: { branchId: c.branch.id, userId: c.kasir, closedAt: null },
        orderBy: { id: "asc" },
      });
      const { expectedCash } = await shiftSummary(t, s.id);
      const beda = peluang(0.15) ? pilih([-5000, -2000, -1000, 1000, 2000]) : 0;
      await closeShift(t, {
        branchId: c.branch.id,
        userId: c.kasir,
        closingCash: D.max(expectedCash.add(beda), 0),
        note: beda ? "Selisih uang kembalian" : null,
      });
    }),
  );

export async function batalNota(c: Cabang) {
  const id = notaHariIni.get(c.nomor)?.at(-1);
  if (!id || (await prisma.document.count({ where: { sourceId: id } }))) return;
  const reason = pilih(["Salah barang", "Pembeli batal", "Salah cara bayar"]);
  await coba("batal nota", () => tx((t) => voidSale(t, { branch: c.branch, userId: c.kasir }, { id, reason })));
}
export async function returNota(c: Cabang) {
  const id = notaHariIni.get(c.nomor)?.[0];
  if (!id) return;
  await coba("retur nota", () =>
    tx(async (t) => {
      const sold = await loadSold(t, c.branch.id, id);
      const l = sold.lines.find((x) => !x.useSerial && x.type === "GOODS");
      if (!l) return;
      const lines = [{ sourceLineId: l.id, qty: "1" }];
      const isi = parseSalesReturn({ clientKey: kunci(), invoiceId: id, lines, note: "Kemasan rusak" });
      const { refund } = quoteSalesReturn(sold, isi.lines);
      await postSalesReturn(t, { branch: c.branch, userId: T.orang.admin }, isi, refund.gt(0) ? tunai(refund) : null);
    }),
  );
}
export const tahan = (c: Cabang, note: string) =>
  coba("nota ditahan", async () => {
    const lines = await keranjang(c, 3);
    if (!lines.length) return;
    const isi = parseHold({ clientKey: kunci(), warehouseId: c.gudang, customerId: null, lines, sales: [], note });
    await tx((t) => holdSale(t, { branch: c.branch, userId: c.kasir, canDiscount: false }, isi));
  });
