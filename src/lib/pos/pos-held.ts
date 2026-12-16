// Transaksi ditahan: Document berstatus DRAFT. Belum menyentuh stok, pembayaran, jurnal, maupun nomor KSR.
// Diskon tidak ikut dikembalikan saat dilanjutkan: kasir tidak boleh memberi diskon, diskon otomatis dihitung ulang.
import { Prisma } from "../../generated/prisma/client";
import type { BranchRef } from "../accounting/journal";
import { advisoryLock } from "../core/lock";
import { parseCart, PosError, priceCart, type Cart } from "./pos-pricing";
import { salesRow } from "./pos-catalog";
import { readClientKey, readCommissions, readSales } from "./pos-sale";
import type { TaxMode } from "../catalog/pricing";
import { lockOpenShift } from "./shift";

type Tx = Prisma.TransactionClient;

export type HoldInput = {
  clientKey: string;
  cart: Cart;
  warehouseId: number;
  sales: number[];
  commissions?: string[];
  note: string | null;
};

export function parseHold(raw: unknown): HoldInput {
  const cart = parseCart(raw);
  const r = raw as Record<string, unknown>;
  if (
    typeof r.warehouseId !== "number" ||
    !Number.isInteger(r.warehouseId) ||
    r.warehouseId < 1 ||
    r.warehouseId > 2147483647
  )
    throw new PosError("Pilih gudang.");
  const sales = readSales(r.sales);
  return {
    clientKey: readClientKey(r.clientKey),
    cart,
    warehouseId: r.warehouseId,
    sales,
    commissions: readCommissions(r.commissions, sales.length),
    note: typeof r.note === "string" ? r.note.trim().slice(0, 60) || null : null,
  };
}

/** Tahan keranjang. Menahan lagi transaksi yang sama menimpa isi lamanya. */
export async function holdSale(
  tx: Tx,
  ctx: { branch: BranchRef; userId: number; canDiscount: boolean; taxMode?: TaxMode; taxRate?: string },
  input: HoldInput,
): Promise<{ id: number }> {
  const { branch, userId } = ctx;
  await advisoryLock(tx, `pos:${input.clientKey}`);
  const old = await tx.document.findUnique({ where: { clientKey: input.clientKey } });
  if (old && (old.branchId !== branch.id || old.userId !== userId || old.type !== "POS_SALE"))
    throw new PosError("Transaksi ini milik kasir lain.");
  if (old && old.status !== "DRAFT") throw new PosError(`Transaksi ini sudah menjadi nota ${old.number}.`);

  const shift = await lockOpenShift(tx, branch.id, userId, "SHARE");
  if (!(await tx.warehouse.findFirst({ where: { id: input.warehouseId, branchId: branch.id, active: true } })))
    throw new PosError("Gudang tidak ditemukan atau bukan milik cabang ini.");
  if ((await tx.salesperson.count({ where: { id: { in: input.sales }, active: true } })) !== input.sales.length)
    throw new PosError("Sales tidak ditemukan atau nonaktif.");
  const cart = await priceCart(tx, input.cart, {
    timezone: branch.timezone,
    at: new Date(),
    canDiscount: ctx.canDiscount,
    taxMode: ctx.taxMode,
    taxRate: ctx.taxRate,
    round: true,
  });

  const head = {
    date: new Date(),
    customerId: cart.customerId,
    warehouseId: input.warehouseId,
    shiftId: shift.id,
    subtotal: cart.subtotal,
    discount: cart.discount,
    tax: cart.tax,
    taxMode: cart.taxMode,
    taxRate: cart.taxRate,
    rounding: cart.rounding,
    total: cart.total,
    note: input.note,
  };
  if (old) {
    await tx.documentLine.deleteMany({ where: { documentId: old.id } });
    await tx.documentSales.deleteMany({ where: { documentId: old.id } });
  }
  const doc = old
    ? await tx.document.update({ where: { id: old.id }, data: head })
    : await tx.document.create({
        // nomor sementara; nomor KSR baru diambil saat dibayar agar urutannya tidak bolong
        data: {
          ...head,
          number: `TAHAN/${input.clientKey}`,
          type: "POS_SALE",
          status: "DRAFT",
          userId,
          branchId: branch.id,
          clientKey: input.clientKey,
        },
      });
  await tx.documentLine.createMany({
    data: cart.lines.map((l, i) => ({
      documentId: doc.id,
      lineNo: i + 1,
      itemId: l.itemId,
      itemUnitId: l.itemUnitId,
      qty: l.qty,
      conversion: l.conversion,
      price: l.unitPrice,
      discount: input.cart.lines[i].discount,
      total: l.net,
      serialNos: l.serials,
    })),
  });
  await tx.documentSales.createMany({
    data: input.sales.map((salespersonId, i) => ({
      documentId: doc.id,
      position: i + 1,
      salespersonId,
      commission: input.commissions?.[i] ?? "0",
    })),
  });
  return { id: doc.id };
}

const mine = (branchId: number, userId: number) => ({ type: "POS_SALE", status: "DRAFT", branchId, userId }) as const;

export type HeldRow = {
  id: number;
  note: string | null;
  customer: string | null;
  date: string;
  total: string;
  items: string;
};

export async function listHeld(db: Tx, branchId: number, userId: number): Promise<HeldRow[]> {
  const docs = await db.document.findMany({
    where: mine(branchId, userId),
    orderBy: { id: "desc" },
    include: {
      customer: { select: { name: true } },
      lines: { include: { item: { select: { name: true } } }, orderBy: { lineNo: "asc" } },
    },
  });
  return docs.map((d) => ({
    id: d.id,
    note: d.note,
    customer: d.customer?.name ?? null,
    date: d.date.toISOString(),
    total: d.total.toFixed(2),
    items:
      d.lines
        .slice(0, 3)
        .map((l) => `${l.qty.toString()} ${l.item.name}`)
        .join(", ") + (d.lines.length > 3 ? `, +${d.lines.length - 3} lagi` : ""),
  }));
}

/** Isi transaksi ditahan untuk dikembalikan ke keranjang. Barisnya tetap di database sampai dibayar atau dihapus. */
export async function loadHeld(db: Tx, branchId: number, userId: number, id: number) {
  const d = await db.document.findFirst({
    where: { id, ...mine(branchId, userId) },
    include: {
      customer: { include: { group: true } },
      sales: { include: { salesperson: true }, orderBy: { position: "asc" } },
      lines: {
        orderBy: { lineNo: "asc" },
        include: {
          item: {
            include: {
              image: { select: { updatedAt: true } },
              units: { include: { unit: true }, orderBy: { conversion: "asc" } },
            },
          },
        },
      },
    },
  });
  if (!d) return null;
  return {
    clientKey: d.clientKey!,
    warehouseId: d.warehouseId!,
    note: d.note ?? "",
    customer: d.customer ? { id: d.customer.id, name: d.customer.name, info: d.customer.group?.name ?? "" } : null,
    sales: d.sales.map((s) => salesRow(s.salesperson, s.commission)),
    rows: d.lines.map((l) => ({
      itemUnitId: l.itemUnitId,
      itemId: l.itemId,
      code: l.item.code,
      name: l.item.name,
      imageVersion: l.item.image?.updatedAt.getTime() ?? null,
      units: l.item.units.map((u) => ({ id: u.id, name: u.unit.name, conversion: u.conversion.toString() })),
      qty: l.qty.toString(),
      useSerial: l.item.useSerial,
      serials: l.serialNos,
    })),
  };
}

/** Hapus transaksi ditahan. Hanya DRAFT milik kasir itu sendiri; nota yang sudah dibayar tidak pernah dihapus. */
export async function removeHeld(tx: Tx, branchId: number, userId: number, id: number): Promise<void> {
  const d = await tx.document.findFirst({ where: { id, ...mine(branchId, userId) }, select: { clientKey: true } });
  if (!d) throw new PosError("Transaksi ditahan tidak ditemukan.");
  await advisoryLock(tx, `pos:${d.clientKey}`);
  // diperiksa ulang setelah kunci didapat: bisa saja baru selesai dibayar
  if (!(await tx.document.findFirst({ where: { id, ...mine(branchId, userId) }, select: { id: true } })))
    throw new PosError("Transaksi ini baru saja dibayar.");
  await tx.documentLine.deleteMany({ where: { documentId: id } });
  await tx.documentSales.deleteMany({ where: { documentId: id } });
  await tx.document.delete({ where: { id } });
}
