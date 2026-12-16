// Batalkan nota kasir: stok kembali dengan biaya asal, jurnal dibalik, dan uang dikembalikan, dalam SATU transaksi database.
// Aturan yang BELUM diverifikasi di iPOS: boleh dibatalkan kapan saja selama periode terbuka; tunai keluar dari laci shift pembatal.
import { Prisma } from "../../generated/prisma/client";
import { assertVoidable, reverseJournal, type BranchRef } from "../accounting/journal";
import { advisoryLock } from "../core/lock";
import { voidPoints } from "../points/points";
import { voidCommission } from "../sales/commission-journal";
import { PosError } from "./pos-pricing";
import { findOpenShift, lockOpenShift, shiftSummary } from "./shift";
import { voidStock } from "../stock/stock-return";

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;
type Tx = Prisma.TransactionClient;

export type VoidSaleResult = { number: string; cashBack: Dec; alreadyVoided: boolean };

export function readReason(v: unknown): string {
  const t = typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "";
  if (t.length < 3) throw new PosError("Alasan pembatalan wajib diisi.");
  if (t.length > 200) throw new PosError("Alasan pembatalan maksimal 200 huruf.");
  return t;
}

/** Aman dipanggil ulang: nota yang sudah batal tidak diproses lagi. Hak akses diperiksa pemanggil. */
export async function voidSale(
  tx: Tx,
  ctx: { branch: BranchRef; userId: number },
  input: { id: number; reason: string },
): Promise<VoidSaleResult> {
  const { branch, userId } = ctx;
  const where = { id: input.id, branchId: branch.id, type: "POS_SALE" } as const;
  const head = await tx.document.findFirst({ where, select: { clientKey: true } });
  if (!head) throw new PosError("Nota tidak ditemukan.");
  // kunci yang sama dengan saat membayar; status dibaca setelah kunci didapat
  await advisoryLock(tx, `pos:${head.clientKey}`);
  const doc = await tx.document.findFirstOrThrow({ where, include: { allocations: { include: { payment: true } } } });
  const paid = doc.allocations.map((a) => a.payment).filter((p) => p.direction === "IN");
  const cashBack = paid.filter((p) => p.method === "CASH").reduce((s, p) => s.add(p.amount), new D(0));
  if (doc.status === "VOID") return { number: doc.number, cashBack, alreadyVoided: true };
  if (doc.status !== "POSTED") throw new PosError("Transaksi ini belum dibayar. Hapus dari daftar ditahan.");
  await assertVoidable(tx, branch, doc.date);

  if (await tx.document.count({ where: { sourceId: doc.id, type: "SALES_RETURN", status: "POSTED" } }))
    throw new PosError("Nota ini sudah punya retur. Batalkan returnya lebih dulu.");

  // urutan kunci sama dengan penjualan: nota, shift, stok, lalu nomor jurnal
  let shiftId: number | null = null;
  if (cashBack.gt(0)) {
    if (!(await findOpenShift(tx, branch.id, userId)))
      throw new PosError("Uang tunai dikembalikan dari laci Anda, jadi Anda harus membuka shift lebih dulu.");
    shiftId = (await lockOpenShift(tx, branch.id, userId, "UPDATE")).id;
    const { expectedCash } = await shiftSummary(tx, shiftId);
    if (cashBack.gt(expectedCash))
      throw new PosError(
        `Uang tercatat di laci Anda hanya ${expectedCash.toFixed(2)}, sedangkan yang dikembalikan ${cashBack.toFixed(2)}. Catat kas masuk lebih dulu.`,
      );
  } else if (await findOpenShift(tx, branch.id, userId)) {
    shiftId = (await lockOpenShift(tx, branch.id, userId, "SHARE")).id;
  }

  const ref = { branch, refType: "POS_SALE", refNo: doc.number };
  // nota yang hanya berisi jasa tidak pernah menyentuh stok
  if (await tx.stockPosting.findUnique({ where: { refType_refNo: { refType: ref.refType, refNo: ref.refNo } } })) {
    await voidStock(tx, { ...ref, date: new Date() });
  }
  const date = new Date();
  const note = `Batal ${doc.number}: ${input.reason}`;
  await reverseJournal(tx, { ...ref, date, note });
  await voidCommission(tx, { ...ref, date, note });
  for (const [i, p] of paid.entries()) {
    await tx.payment.create({
      data: {
        number: `${doc.number}-V${i + 1}`,
        date,
        direction: "OUT",
        method: p.method,
        amount: p.amount,
        bankId: p.bankId,
        eMoneyId: p.eMoneyId,
        reference: p.reference,
        branchId: branch.id,
        userId,
        shiftId,
        allocations: { create: { documentId: doc.id, amount: p.amount } },
      },
    });
  }
  await voidPoints(tx, { branch, userId, date, refNo: doc.number }, { documentId: doc.id });
  await tx.document.update({
    where: { id: doc.id },
    data: { status: "VOID", voidedAt: date, voidedById: userId, voidReason: input.reason },
  });
  return { number: doc.number, cashBack, alreadyVoided: false };
}
