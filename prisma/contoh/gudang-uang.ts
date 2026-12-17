// Kejadian persediaan dan keuangan untuk prisma/data-transaksi.ts.
import { parseCash, postCash, voidCash } from "../../src/lib/accounting/cash";
import { mappedAccounts, postJournal } from "../../src/lib/accounting/journal";
import { parseManual, postManual } from "../../src/lib/accounting/manual-journal";
import {
  parseOpening,
  parseOpeningDebt,
  postOpeningDebt,
  saveAccountOpening,
} from "../../src/lib/accounting/opening-balance";
import { clearGiro, openBills, parseSettlement, postSettlement, type Side } from "../../src/lib/accounting/settlement";
import { nextNumber } from "../../src/lib/core/numbering";
import { prisma } from "../../src/lib/core/prisma";
import { pointBalance } from "../../src/lib/points/points";
import { parseRedeem, postRedeem } from "../../src/lib/points/redeem";
import { postStockIn } from "../../src/lib/stock/stock";
import { parseStockDraft, postItemIn, postItemOut, saveStockDraft, type FormType } from "../../src/lib/stock/stock-doc";
import { itemAccounts } from "../../src/lib/stock/stock-journal";
import { addOpnameItem, countOpnameLine, createOpname, postOpname } from "../../src/lib/stock/stock-opname";
import { postTransfer, receiveTransfer, rejectTransfer } from "../../src/lib/stock/stock-send";
import { BARANG } from "./barang";
import { antara, Asli, campur, kini, peluang, pilih } from "./jam";
import { PERORANGAN } from "./kasir";
import { coba, D, HARI, hariIni, kunci, nilai, saldo, stok, T, tambahHari, tx, type Cabang, type Tx } from "./toko";

const gudang = (c: Cabang) => ({ branch: c.branch, userId: T.orang.gudang });
const uang = (c: Cabang) => ({ branch: c.branch, userId: T.orang.akun });
const BIASA = BARANG.filter((x) => !x.serial);

// ---------- saldo awal ----------
export async function saldoAwalBarang(c: Cabang) {
  const skala = [1, 0.5, 0.4][c.nomor];
  const isi = BIASA.map((x) => ({
    ...T.item[x.kode],
    modal: String(x.modal),
    qty: String(Math.max(12, Math.round(x.laku * 14 * skala))),
  }));
  await tx(async (t) => {
    const date = new Date();
    const number = await nextNumber(t, c.branch, "SA", date);
    await t.stockDocument.create({
      data: {
        number,
        type: "OPENING",
        status: "POSTED",
        date,
        toWarehouseId: c.gudang,
        note: "Saldo awal barang (data contoh)",
        branchId: c.branch.id,
        userId: T.orang.admin,
        lines: { create: isi.map((x) => ({ itemId: x.id, itemUnitId: x.pcs, qty: x.qty, cost: x.modal })) },
      },
    });
    const ref = { branch: c.branch, refType: "OPENING", refNo: number, date };
    const r = await postStockIn(t, {
      ...ref,
      lines: isi.map((x) => ({ itemId: x.id, warehouseId: c.gudang, qty: x.qty, unitCost: x.modal })),
    });
    const ids = r.done.map((d) => d.itemId);
    const acc = await itemAccounts(t, c.branch.id, ids);
    const { SA_HPP } = await mappedAccounts(t, c.branch.id, ["SA_HPP"] as const);
    await postJournal(t, {
      ...ref,
      note: `Saldo awal item ${number}`,
      lines: [
        ...r.done.map((d) => ({ accountId: acc.get(d.itemId)!.inventory, debit: d.value })),
        { accountId: SA_HPP, credit: r.totalValue },
      ],
    });
  });
}
export async function saldoAwalAkun(c: Cabang) {
  const { akun } = T;
  const debit: Record<string, number> = {
    "1100": [15_000_000, 8_000_000, 8_000_000][c.nomor],
    "1101": 500_000,
    "1102": [120_000_000, 45_000_000, 40_000_000][c.nomor],
    "1110": 15_000_000,
    "1201": [36_000_000, 18_000_000, 18_000_000][c.nomor],
  };
  const modal = Object.values(debit).reduce((a, b) => a + b, 0);
  const lines = [
    ...Object.entries(debit).map(([kode, n]) => ({ accountId: akun[kode], debit: nilai(n) })),
    { accountId: akun["3102"], credit: nilai(modal) },
  ];
  const isi = parseOpening({ clientKey: kunci(), date: hariIni(c), seen: null, lines });
  await tx((t) => saveAccountOpening(t, uang(c), isi));
}
export async function tagihanLama(
  c: Cabang,
  side: Side,
  partyId: number,
  externalNo: string,
  total: string,
  tempo: number,
) {
  const date = hariIni(c);
  const raw = { clientKey: kunci(), partyId, externalNo, date, dueDate: tambahHari(date, tempo), total };
  await tx((t) => postOpeningDebt(t, uang(c), side, parseOpeningDebt(raw, side)));
}

// ---------- pelunasan ----------
export const giro: { c: Cabang; side: Side; id: number; cair: number }[] = [];
/** Bayar tagihan yang jatuh tempo. Sebagian sengaja dilewati, supaya ada yang terlambat. */
export async function lunasi(c: Cabang, side: Side, hari: number) {
  const dueBefore = new Asli(kini() + (side === "hutang" ? 2 : 0) * HARI);
  const bills = await openBills(prisma, side, { branchId: c.branch.id, dueBefore, take: 100 });
  for (const partyId of new Set(bills.map((x) => x.partyId))) {
    if (peluang(side === "hutang" ? 0.35 : 0.55)) continue;
    const potong = peluang(0.12);
    let lines = bills
      .filter((x) => x.partyId === partyId)
      .slice(0, 4)
      .map((x) => {
        const sisa = new D(x.balance);
        const discount = potong ? sisa.mul(0.01).toDecimalPlaces(0) : new D(0);
        return { documentId: x.id, amount: nilai(sisa.sub(discount)), discount: nilai(discount) };
      });
    const pertama = new D(lines[0].amount);
    if (peluang(0.15) && pertama.gt(200_000))
      lines = [{ ...lines[0], amount: nilai(pertama.div(2000).floor().mul(1000)), discount: "0.00" }];
    const total = lines.reduce((s, l) => s.add(l.amount), new D(0));
    const amount = nilai(total);
    const bg = total.gt(1_500_000) && peluang(0.25);
    const kecil = total.lt(side === "piutang" ? 3_000_000 : 1_000_000) && peluang(0.45);
    const bankId = T.bank1.id;
    const money = bg
      ? { method: "GIRO", bankId, amount, reference: `BG${antara(100000, 999999)}` }
      : kecil
        ? { method: "CASH", amount }
        : { method: "TRANSFER", bankId, amount, reference: `TRF${antara(100000, 999999)}` };
    const isi = { clientKey: kunci(), partyId, date: hariIni(c), money, lines };
    const r = await coba(side === "hutang" ? "bayar hutang" : "terima piutang", () =>
      tx((t) => postSettlement(t, uang(c), side, parseSettlement(isi, side))),
    );
    if (r && bg) giro.push({ c, side, id: r.id, cair: hari + antara(4, 8) });
  }
}
export const cairkan = (g: (typeof giro)[number]) =>
  coba("BG cair", () => tx((t) => clearGiro(t, uang(g.c), g.side, g.id, hariIni(g.c))));

// ---------- kas dan jurnal ----------
export const kas = (c: Cabang, type: "IN" | "OUT" | "TRANSFER", dari: string, ke: string, n: number, note: string) =>
  coba(`kas ${{ IN: "masuk", OUT: "keluar", TRANSFER: "transfer" }[type]}`, () => {
    const lines = [{ accountId: T.akun[ke], amount: nilai(n) }];
    const isi = parseCash({ clientKey: kunci(), date: hariIni(c), accountId: T.akun[dari], note, lines }, type);
    return tx((t) => postCash(t, uang(c), type, isi));
  });
/** Setoran mingguan: kas kasir ke kas toko, lalu kelebihannya ke bank. */
export async function setor(c: Cabang) {
  const laci = Math.floor(((await saldo(c, "1101")) - 500_000) / 50_000) * 50_000;
  if (laci > 0) await kas(c, "TRANSFER", "1101", "1100", laci, "Setoran kas kasir");
  const toko = Math.floor(((await saldo(c, "1100")) - 6_000_000) / 100_000) * 100_000;
  if (toko > 0) await kas(c, "TRANSFER", "1100", "1102", toko, "Setor tunai ke bank");
}
export async function batalKas(c: Cabang) {
  const r = await kas(c, "OUT", "1100", "5406", 75_000, "Beli lampu toko");
  if (r) await coba("batal kas", () => tx((t) => voidCash(t, uang(c), "OUT", r.id, "Salah jumlah")));
}
export const penyusutan = (c: Cabang) =>
  coba("jurnal penyusutan", () => {
    const n = nilai(c.nomor === 0 ? 600_000 : 300_000);
    const lines = [
      { accountId: T.akun["5405"], debit: n },
      { accountId: T.akun["1202"], credit: n },
    ];
    const note = "Penyusutan peralatan toko";
    const isi = parseManual({ clientKey: kunci(), date: hariIni(c), note, isAdjustment: true, lines });
    return tx((t) => postManual(t, uang(c), isi));
  });

// ---------- persediaan ----------
const simpan = (t: Tx, c: Cabang, type: FormType, lines: object[], note: string, toWarehouseId?: number) => {
  const raw = { warehouseId: c.gudang, toWarehouseId, date: hariIni(c), note, lines };
  return saveStockDraft(t, gudang(c), type, { id: null, clientKey: kunci(), input: parseStockDraft(raw, type) });
};
async function acakBarang(c: Cabang, minimal: number, banyak: number, dari: number, sampai: number) {
  const ada = await stok(c.gudang);
  return campur(BIASA.filter((x) => (ada.get(T.item[x.kode].id) ?? 0) >= minimal))
    .slice(0, banyak)
    .map((x) => ({ itemUnitId: T.item[x.kode].pcs, qty: String(antara(dari, sampai)) }));
}
export async function kirimBarang(c: Cabang, keGudang: number, note: string): Promise<number | null> {
  const lines = await acakBarang(c, 40, 5, 6, 14);
  if (!lines.length) return null;
  return coba("transfer gudang", () =>
    tx(async (t) => {
      const d = await simpan(t, c, "TRANSFER", lines, note, keGudang);
      await postTransfer(t, gudang(c), d.id);
      return d.id;
    }),
  );
}
export const terimaKiriman = (c: Cabang, id: number, tolak: boolean) =>
  coba(tolak ? "tolak kiriman" : "terima kiriman", () =>
    tx(async (t) => {
      if (tolak) await rejectTransfer(t, gudang(c), id, "Kardus basah, barang dikembalikan");
      else await receiveTransfer(t, gudang(c), id);
    }),
  );
export const barangKeluar = (c: Cabang, note: string, posting = true) =>
  coba(posting ? "item keluar" : "draf item keluar", async () => {
    const lines = await acakBarang(c, 7, 2, 1, 3);
    await tx(async (t) => {
      const d = await simpan(t, c, "ITEM_OUT", lines, note);
      if (posting) await postItemOut(t, gudang(c), d.id);
    });
  });
export const barangBonus = (c: Cabang) =>
  coba("item masuk", () =>
    tx(async (t) => {
      const lines = [
        { itemUnitId: T.item.CTH117.pcs, qty: "12", cost: "7300" },
        { itemUnitId: T.item.CTH115.pcs, qty: "10", cost: "8600" },
      ];
      const d = await simpan(t, c, "ITEM_IN", lines, "Bonus dari supplier");
      await postItemIn(t, gudang(c), d.id);
    }),
  );
export const opname = (c: Cabang, banyak: number, posting: boolean) =>
  coba(posting ? "opname" : "draf opname", async () => {
    const ada = await stok(c.gudang);
    const note = "Hitung stok rak depan";
    const d = await tx((t) => createOpname(t, gudang(c), { clientKey: kunci(), warehouseId: c.gudang, note }));
    for (const x of campur(BIASA).slice(0, banyak)) {
      const { id, pcs } = T.item[x.kode];
      await tx((t) => addOpnameItem(t, gudang(c), d.id, pcs));
      const baris = await prisma.stockDocumentLine.findFirstOrThrow({ where: { stockDocumentId: d.id, itemId: id } });
      const fisik = Math.max(0, (ada.get(id) ?? 0) + (peluang(0.35) ? pilih([-2, -1, -1, 1]) : 0));
      await tx((t) => countOpnameLine(t, gudang(c), d.id, baris.id, String(fisik)));
    }
    if (posting) await tx((t) => postOpname(t, gudang(c), d.id));
  });

/** Pelanggan dengan poin terbanyak menukar satu hadiah. */
export async function tukarPoin(c: Cabang) {
  let kaya = { id: 0, poin: 0 };
  for (const k of PERORANGAN) {
    const { id } = T.pelanggan[k];
    const poin = await pointBalance(prisma, id);
    if (poin > kaya.poin) kaya = { id, poin };
  }
  if (kaya.poin < 60) return;
  const lines = [{ itemUnitId: T.item.CTH124.pcs, qty: 1 }];
  const isi = { clientKey: kunci(), customerId: kaya.id, warehouseId: c.gudang, expectedPoints: 60, lines };
  const ctx = { branch: c.branch, userId: T.orang.admin };
  await coba("tukar poin", () => tx((t) => postRedeem(t, ctx, parseRedeem(isi))));
}
