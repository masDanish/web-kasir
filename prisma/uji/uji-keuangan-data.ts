// Data uji Modul 9: data persediaan ditambah akun, pelanggan, dan bank yang dibutuhkan keuangan.
import { randomUUID } from "node:crypto";
import { Prisma, type AccountType } from "../../src/generated/prisma/client";
import { localDate } from "../../src/lib/core/dates";
import { prisma } from "../../src/lib/core/prisma";
import { parseDraft } from "../../src/lib/purchase/purchase";
import { postInvoice, saveInvoice } from "../../src/lib/purchase/purchase-invoice";
import { parseSalesDraft, type SalesCtx } from "../../src/lib/sales/sales";
import { postSalesInvoice, saveSalesInvoice } from "../../src/lib/sales/sales-invoice";
import { siapkan, tx } from "./uji-stok-data";

const TAMBAHAN: Record<string, AccountType> = {
  JUAL_TUNAI: "ASSET",
  JUAL_KREDIT: "ASSET",
  JUAL_DEBIT: "ASSET",
  JUAL_KK: "ASSET",
  JUAL_POT: "REVENUE",
  JUAL_PAJAK: "LIABILITY",
  JUAL_BIAYA: "REVENUE",
  JUAL_BULAT: "REVENUE",
  KSR_BULAT: "REVENUE",
  PO_KAS: "ASSET",
  PO_DP: "ASSET",
  SO_KAS: "ASSET",
  SO_DP: "LIABILITY",
  SA_HPP: "EQUITY",
  HU_POT: "REVENUE",
  PI_POT: "EXPENSE",
  KSR_KOMISI: "EXPENSE",
  HISTORICAL: "EQUITY",
  LABATAHAN: "EQUITY",
};
const JENIS: Record<string, AccountType> = {
  ITEM_HPP: "COGS",
  ITEM_JUAL: "REVENUE",
  IM_HPP: "EXPENSE",
  IK_HPP: "EXPENSE",
  OP_HPP: "EXPENSE",
  KSR_POT: "REVENUE",
  KSR_PAJAK: "LIABILITY",
  BELI_KREDIT: "LIABILITY",
};
const SAMA = [
  ["RB_TUNAI", "BELI_TUNAI"],
  ["RB_KREDIT", "BELI_KREDIT"],
  ["RB_PAJAK", "BELI_PAJAK"],
  ["RJ_TUNAI", "JUAL_TUNAI"],
  ["RJ_KREDIT", "JUAL_KREDIT"],
  ["RJ_POT", "JUAL_POT"],
  ["RJ_PAJAK", "JUAL_PAJAK"],
  ["JUAL_KOMISI", "KSR_KOMISI"],
  ["RJ_KOMISI", "KSR_KOMISI"],
] as const;
const KAS = ["BELI_TUNAI", "JUAL_TUNAI", "KSR_TUNAI", "PO_KAS", "SO_KAS"];

export async function siapkanKeuangan(P: string) {
  const d = await siapkan(P);
  const beban = (await prisma.account.create({ data: { code: `${P}-BEBAN`, name: "Beban listrik", type: "EXPENSE" } }))
    .id;
  const pendapatan = (
    await prisma.account.create({ data: { code: `${P}-LAIN`, name: "Pendapatan lain", type: "REVENUE" } })
  ).id;
  const modal = (await prisma.account.create({ data: { code: `${P}-MODAL`, name: "Modal", type: "EQUITY" } })).id;
  const rekening = (
    await prisma.account.create({ data: { code: `${P}-BANK`, name: "Rekening", type: "ASSET", isCashBank: true } })
  ).id;
  const bank = (
    await prisma.bank.create({ data: { name: `${P} Bank`, debitAccountId: rekening, creditAccountId: rekening } })
  ).id;
  for (const c of [d.A, d.B]) {
    const branchId = c.ctx.branch.id;
    for (const [key, type] of Object.entries(TAMBAHAN))
      c.akun[key] = (
        await prisma.account.create({ data: { code: `${c.ctx.branch.code}-${key}`, name: key, type } })
      ).id;
    for (const [key, sumber] of SAMA) c.akun[key] = c.akun[sumber];
    for (const [key, type] of Object.entries(JENIS))
      await prisma.account.update({ where: { id: c.akun[key] }, data: { type } });
    await prisma.account.updateMany({ where: { id: { in: KAS.map((k) => c.akun[k]) } }, data: { isCashBank: true } });
    await prisma.accountMapping.createMany({
      data: Object.entries(c.akun).map(([key, accountId]) => ({ branchId, key, accountId })),
      skipDuplicates: true,
    });
  }
  const pelanggan = (
    await prisma.customer.create({ data: { code: `${P}-P`, name: "Pelanggan uji", creditLimit: "999999999" } })
  ).id;
  const jualCtx = (c: typeof d.A): SalesCtx => ({ ...c.ctx, canPrice: true });
  return { ...d, beban, pendapatan, modal, rekening, bank, pelanggan, jualCtx };
}
type D = Awaited<ReturnType<typeof siapkanKeuangan>>;
type Cabang = D["A"];
const hari = (c: Cabang) => localDate(new Date(), c.ctx.branch.timezone);

/** Faktur beli kredit satu baris, tanpa pajak. paid = dibayar tunai saat posting. */
export async function beli(d: D, c: Cabang, total: string, paid: string | null = null, date = hari(c)) {
  const input = parseDraft({
    supplierId: d.supplier,
    warehouseId: c.gudang[0],
    date,
    taxMode: "NONE",
    otherCost: "0",
    lines: [
      { itemUnitId: d.barang[0].pcs, qty: "10", price: new Prisma.Decimal(total).div(10).toFixed(2), discount: null },
    ],
  });
  return tx(async (t) => {
    const x = await saveInvoice(t, c.ctx, { id: null, clientKey: randomUUID(), orderId: null, dueDate: null, input });
    await postInvoice(t, c.ctx, {
      id: x.id,
      deposit: "0",
      payment: paid ? { method: "CASH", bankId: null, reference: null, amount: paid } : null,
    });
    return x;
  });
}

/** Faktur jual kredit: 10 pcs, harga diketik. */
export async function jual(d: D, c: Cabang, total: string, paid: string | null = null, date = hari(c)) {
  const input = parseSalesDraft({
    customerId: d.pelanggan,
    warehouseId: c.gudang[0],
    date,
    taxMode: "NONE",
    otherCost: "0",
    lines: [
      { itemUnitId: d.barang[0].pcs, qty: "10", price: new Prisma.Decimal(total).div(10).toFixed(2), discount: "0" },
    ],
  });
  return tx(async (t) => {
    const x = await saveSalesInvoice(t, d.jualCtx(c), {
      id: null,
      clientKey: randomUUID(),
      orderId: null,
      dueDate: null,
      input,
    });
    await postSalesInvoice(t, d.jualCtx(c), {
      id: x.id,
      deposit: "0",
      payment: paid ? { method: "CASH", bankId: null, reference: null, amount: paid } : null,
      overrideCredit: false,
    });
    return x;
  });
}
