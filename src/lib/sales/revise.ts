// "Ubah" faktur atau pesanan jual yang sudah diposting (keputusan pemilik 2026-12-22, ikut usulan): dokumen terposting tidak
// pernah diedit, jadi dokumen lama dibatalkan dengan jurnal pembalik, lalu draf baru bernomor baru dibuat berisi data yang sama.
// iPOS membuka faktur tersimpan untuk diedit langsung; di sini hasilnya sama tetapi jejaknya tetap ada [perlu dicek di iPOS].
import { randomUUID } from "node:crypto";
import type { Prisma } from "../../generated/prisma/client";
import { localDate } from "../core/dates";
import { withoutLimits } from "../core/limit-scope";
import { lockSales, SALES_INVOICE, SALES_ORDER, SalesError, storedSalesDraft, type SalesCtx } from "./sales";
import { saveSalesInvoice, voidSalesInvoice } from "./sales-invoice";
import { saveSalesOrder, voidSalesOrder } from "./sales-order";

type Tx = Prisma.TransactionClient;

/**
 * Batalkan dokumen terposting lalu buat draf penggantinya. Harga, diskon, dan potongan dibawa apa adanya sebagai isian yang
 * sudah disetujui, jadi angkanya sama walau harga master atau promo sudah berubah. Semua pemeriksaan pembatalan berlaku
 * (pelunasan, retur, pengiriman pesanan, periode tertutup); gagal di mana pun berarti tidak ada yang berubah.
 */
export async function reviseSalesDoc(
  tx: Tx,
  ctx: SalesCtx,
  type: "SALE" | "SALES_ORDER",
  id: number,
  reason: string,
): Promise<{ id: number; number: string; old: string }> {
  const kind = type === "SALE" ? SALES_INVOICE : SALES_ORDER;
  const doc = await lockSales(tx, ctx, kind, id);
  if (doc.status !== "POSTED")
    throw new SalesError(`Hanya ${kind.label.toLowerCase()} yang sudah diposting yang bisa diubah.`);
  const tz = ctx.branch.timezone;
  const stored = storedSalesDraft(doc, tz);
  const input = {
    ...stored,
    // komisi hanya dibawa untuk sales yang komisinya diketik; yang lain dihitung lagi saat diposting
    commissions: doc.sales.map((s) => (s.commissionSystem === "NONE" ? s.commission.toFixed(2) : "0")),
    lines: doc.lines.map((l) => ({
      itemUnitId: l.itemUnitId,
      qty: l.qty.toString(),
      price: l.price.toFixed(2),
      // diskon terkunci di baris terposting; "0" = memang tanpa diskon, supaya promo baru tidak ikut
      discount: l.discountPerUnit ? null : (l.discount ?? "0"),
      discountPerUnit: l.discountPerUnit?.toFixed(2) ?? null,
      sourceLineId: l.sourceLineId,
      serials: l.serialNos,
    })),
  };
  const note = `Batal untuk diubah: ${reason}`;
  if (type === "SALE") await voidSalesInvoice(tx, ctx, id, note);
  else await voidSalesOrder(tx, ctx, id, note);
  // angka dokumen lama sudah pernah disetujui, jadi boleh disalin walau pengubah tidak punya hak harga
  const approved = { ...ctx, canPrice: true, canDiscount: true };
  const draft = await withoutLimits(() =>
    type === "SALE"
      ? saveSalesInvoice(tx, approved, {
          id: null,
          clientKey: randomUUID(),
          orderId: doc.sourceId,
          dueDate: doc.dueDate ? localDate(doc.dueDate, tz) : null,
          input,
        })
      : saveSalesOrder(tx, approved, {
          id: null,
          clientKey: randomUUID(),
          input,
          deliveryDate: doc.deliveryDate ? localDate(doc.deliveryDate, tz) : null,
        }),
  );
  return { id: draft.id, number: draft.number, old: doc.number };
}
