// Isi struk kasir, dibaca dari nota yang sudah tersimpan (bukan dari keranjang).
import { Prisma } from "../../generated/prisma/client";
import type { TaxMode } from "../catalog/pricing";
import { generalOf } from "../core/app-settings";
import { diskonBaris } from "../core/format";
import { customerLedger } from "../points/points";
import { METHOD_LABEL } from "./shift";

const D = Prisma.Decimal;

export type ReceiptData = {
  /** struk retur: faktur atau nota asalnya, dan cara uangnya kembali ada di payments */
  returnOf?: string;
  company: { name: string; address: string; phone: string; taxNumber: string };
  branch: string;
  number: string;
  date: string;
  cashier: string;
  customer: string | null;
  sales: string[];
  note: string | null;
  voided: boolean;
  lines: {
    name: string;
    qty: string;
    unit: string;
    price: string;
    discount: string | null; // siap tampil: "10+5%" atau "Rp2.000/satuan"
    total: string;
    serials?: string[];
  }[];
  subtotal: string;
  discount: string; // nilai diskon nota
  discountText: string | null; // contoh "10+5"
  otherCost?: string; // hanya struk retur
  taxMode: TaxMode;
  taxRate: string;
  tax: string;
  rounding: string;
  total: string;
  payments: { label: string; amount: string }[]; // tunai = uang yang diterima
  change: string;
  points: { earned: number; spent: number; balance: number } | null; // null = nota tidak menyentuh poin
};

/** Kop cetakan. Sumbernya di Pengaturan Umum: Data Perusahaan, atau cabang dengan alamat gudang aktif pertamanya. */
export async function readCompany(
  db: Prisma.TransactionClient,
  branch: { id: number; name: string },
): Promise<ReceiptData["company"]> {
  const v = ((await db.setting.findUnique({ where: { key: "company" } }))?.value ?? {}) as Record<string, unknown>;
  const text = (k: string) => (typeof v[k] === "string" ? (v[k] as string) : "");
  const company = {
    name: text("name"),
    address: [text("address"), text("address2")].filter(Boolean).join("\n"),
    phone: text("phone"),
    taxNumber: text("taxNumber"),
  };
  if ((await generalOf(db)).companySource === "COMPANY") return company;
  const place = await db.warehouse.findFirst({
    where: { branchId: branch.id, isTransit: false, active: true },
    orderBy: { id: "asc" },
  });
  return {
    ...company,
    name: branch.name,
    address: place?.address || company.address,
    phone: place?.phone || company.phone,
  };
}

/** null = tidak ada, belum dibayar, atau bukan milik cabang ini. `userId` membatasi ke nota milik kasir itu. */
export async function loadReceipt(
  db: Prisma.TransactionClient,
  branch: { id: number; name: string; timezone: string },
  id: number,
  userId?: number,
): Promise<ReceiptData | null> {
  const d = await db.document.findFirst({
    where: {
      id,
      branchId: branch.id,
      type: "POS_SALE",
      status: { in: ["POSTED", "VOID"] },
      ...(userId === undefined ? {} : { userId }),
    },
    include: {
      user: { select: { username: true } },
      customer: { select: { name: true } },
      points: { where: { reversesId: null }, orderBy: { id: "asc" } },
      sales: { include: { salesperson: { select: { name: true } } }, orderBy: { position: "asc" } },
      lines: {
        include: { item: { select: { name: true } }, itemUnit: { include: { unit: true } } },
        orderBy: { lineNo: "asc" },
      },
      allocations: {
        include: { payment: { include: { bank: { select: { name: true } }, eMoney: { select: { name: true } } } } },
        orderBy: { paymentId: "asc" },
      },
    },
  });
  if (!d) return null;
  const paid = d.allocations.map((a) => a.payment).filter((p) => p.direction === "IN");
  const change = paid.reduce((s, p) => (p.tendered ? s.add(p.tendered).sub(p.amount) : s), new D(0));
  const pointsOf = (type: string) =>
    Math.abs(d.points.filter((p) => p.type === type).reduce((s, p) => s + p.points, 0));
  // saldo tepat setelah nota ini, jadi cetak ulang menampilkan angka yang sama
  const lastPoint = d.points.at(-1);
  const balance = lastPoint
    ? (await customerLedger(db, lastPoint.customerId, { upTo: lastPoint.id })).after.get(lastPoint.id)!
    : null;
  const beforeTax = d.taxMode === "EXCLUDE" ? d.total.sub(d.tax) : d.total;
  return {
    company: await readCompany(db, branch),
    branch: branch.name,
    number: d.number,
    date: new Intl.DateTimeFormat("id-ID", {
      timeZone: branch.timezone,
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(d.date),
    cashier: d.user.username,
    customer: d.customer?.name ?? null,
    sales: d.sales.map((s) => s.salesperson.name),
    note: d.note,
    voided: d.status === "VOID",
    lines: d.lines.map((l) => ({
      name: l.item.name,
      qty: l.qty.toString(),
      unit: l.itemUnit.unit.name,
      price: l.price.toFixed(2),
      discount: l.discountPerUnit === null && l.discount ? `${l.discount}%` : diskonBaris(l),
      total: l.total.toFixed(2),
      serials: l.serialNos,
    })),
    subtotal: d.subtotal.toFixed(2),
    discount: d.subtotal.sub(beforeTax.sub(d.rounding)).toFixed(2),
    discountText: d.discount,
    taxMode: d.taxMode,
    taxRate: d.taxRate.toString(),
    tax: d.tax.toFixed(2),
    rounding: d.rounding.toFixed(2),
    total: d.total.toFixed(2),
    payments: paid.map((p) => ({
      label: [METHOD_LABEL[p.method], p.bank?.name ?? p.eMoney?.name].filter(Boolean).join(" "),
      amount: (p.tendered ?? p.amount).toFixed(2),
    })),
    change: change.toFixed(2),
    points: balance === null ? null : { earned: pointsOf("EARN"), spent: pointsOf("PAY"), balance },
  };
}

/** Retur penjualan di kertas struk. Angkanya sama dengan cetakan A4 dan halaman rinciannya. */
export async function loadReturnReceipt(
  db: Prisma.TransactionClient,
  branch: { id: number; name: string; timezone: string },
  id: number,
): Promise<ReceiptData | null> {
  const d = await db.document.findFirst({
    where: { id, branchId: branch.id, type: "SALES_RETURN" },
    include: {
      user: { select: { username: true } },
      customer: { select: { name: true } },
      source: { select: { number: true } },
      lines: {
        include: { item: { select: { name: true } }, itemUnit: { include: { unit: true } } },
        orderBy: { lineNo: "asc" },
      },
      allocations: { include: { payment: { select: { method: true, direction: true } } } },
      offsetsAsReturn: { select: { amount: true } },
    },
  });
  if (!d) return null;
  const offset = d.offsetsAsReturn.reduce((s, o) => s.add(o.amount), new D(0));
  const byPoint = d.allocations
    .filter((a) => a.payment.method === "POINT" && a.payment.direction === "OUT")
    .reduce((s, a) => s.add(a.amount), new D(0));
  // hitungan yang sama dengan DocTotals di cetakan A4
  const cost = d.otherCostSeparate ? new D(0) : d.otherCost;
  const beforeTax = d.taxMode === "EXCLUDE" ? d.total.sub(d.tax) : d.total;
  const discount = d.discount ? d.subtotal.sub(beforeTax.sub(cost).sub(d.rounding)) : new D(0);
  return {
    returnOf: d.source?.number ?? "Tanpa faktur",
    company: await readCompany(db, branch),
    branch: branch.name,
    number: d.number,
    date: new Intl.DateTimeFormat("id-ID", {
      timeZone: branch.timezone,
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(d.date),
    cashier: d.user.username,
    customer: d.customer?.name ?? null,
    sales: [],
    note: d.note,
    voided: d.status === "VOID",
    lines: d.lines.map((l) => ({
      name: l.item.name,
      qty: l.qty.toString(),
      unit: l.itemUnit.unit.name,
      price: l.price.toFixed(2),
      discount: null,
      total: l.total.toFixed(2),
      serials: l.serialNos,
    })),
    subtotal: d.subtotal.toFixed(2),
    discount: discount.toFixed(2),
    discountText: d.discount,
    otherCost: cost.toFixed(2),
    taxMode: d.taxMode,
    taxRate: d.taxRate.toString(),
    tax: d.tax.toFixed(2),
    rounding: d.rounding.toFixed(2),
    total: d.total.toFixed(2),
    payments: [
      { label: "Memotong piutang", amount: offset },
      { label: "Kembali sebagai poin", amount: byPoint },
    ]
      .filter((p) => p.amount.gt(0))
      .map((p) => ({ ...p, amount: p.amount.toFixed(2) })),
    change: d.total.sub(offset).sub(byPoint).toFixed(2),
    points: null,
  };
}

/** Contoh isi untuk pratinjau dan cetak uji. Bukan nota sungguhan. */
export function sampleReceipt(
  company: ReceiptData["company"],
  branch: string,
  tax: { mode: TaxMode; rate: string },
): ReceiptData {
  const base = new D("46800");
  const rate = new D(tax.rate);
  const raw =
    tax.mode === "EXCLUDE"
      ? base.mul(rate).div(100)
      : tax.mode === "INCLUDE"
        ? base.mul(rate).div(rate.add(100))
        : new D(0);
  const value = raw.toDecimalPlaces(2);
  const total = tax.mode === "EXCLUDE" ? base.add(value) : base;
  return {
    company,
    branch,
    number: "CETAK UJI",
    date: "31/12/2026, 09.30",
    cashier: "kasir",
    customer: null,
    sales: ["Andi", "Budi"],
    note: null,
    voided: false,
    lines: [
      { name: "Contoh barang", qty: "2", unit: "pcs", price: "4000.00", discount: null, total: "8000.00" },
      {
        name: "Contoh barang dengan nama yang panjang sekali",
        qty: "12",
        unit: "pcs",
        price: "4000.00",
        discount: "10+5%",
        total: "41040.00",
      },
      { name: "Contoh gula timbang", qty: "0.25", unit: "kg", price: "11840.00", discount: null, total: "2960.00" },
    ],
    subtotal: "52000.00",
    discount: "5200.00",
    discountText: "10",
    taxMode: tax.mode,
    taxRate: rate.toString(),
    tax: value.toFixed(2),
    rounding: "0.00",
    total: total.toFixed(2),
    payments: [{ label: "Tunai", amount: "100000.00" }],
    change: new D(100000).sub(total).toFixed(2),
    points: null,
  };
}
