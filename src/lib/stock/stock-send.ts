// Transfer gudang (Modul 8). Dalam satu cabang barang langsung pindah. Antar cabang barang menunggu di gudang transit milik
// cabang pengirim sampai penerima menerima atau menolak, jadi total stok semua gudang tidak pernah berubah.
// Persediaan tetap milik pengirim selama di jalan; jurnal dua cabang dibuat bersamaan saat barang diterima.
import { Prisma } from "../../generated/prisma/client";
import { assertVoidable, postJournal, type BranchRef, type JournalLineInput } from "../accounting/journal";
import { advisoryLock } from "../core/lock";
import { lockStock, StockError } from "./stock";
import {
  lockStockDoc,
  lockStockDraft,
  ownWarehouse,
  requireStock,
  settleStockDraft,
  targetWarehouse,
  type StockCtx,
} from "./stock-doc";
import { itemAccounts } from "./stock-journal";
import { voidStock } from "./stock-return";
import { postStockTransfer } from "./stock-transfer";

const D = Prisma.Decimal;
type Tx = Prisma.TransactionClient;
const SEND = "TRANSFER";
const RECEIVE = "TRANSFER_TERIMA";

const toRef = (b: BranchRef): BranchRef => ({ id: b.id, code: b.code, timezone: b.timezone });

/** Gudang transit cabang pengirim, dibuat saat pertama dipakai. Selalu nonaktif supaya tidak bisa dipilih di transaksi mana pun. */
async function transitOf(tx: Tx, branch: BranchRef): Promise<number> {
  await advisoryLock(tx, `transit:${branch.id}`);
  const w = await tx.warehouse.findFirst({ where: { branchId: branch.id, isTransit: true }, select: { id: true } });
  return (
    w ??
    (await tx.warehouse.create({
      data: {
        code: `TRANSIT-${branch.code}`,
        name: "Barang dalam perjalanan",
        branchId: branch.id,
        isTransit: true,
        active: false,
      },
      select: { id: true },
    }))
  ).id;
}

/** Akun TR_ANTAR harus sudah diatur dan sama di kedua cabang; bila beda, saldonya tidak akan pernah habis. */
async function bridgeAccount(tx: Tx, from: BranchRef, to: BranchRef): Promise<number> {
  const rows = await tx.accountMapping.findMany({ where: { key: "TR_ANTAR", branchId: { in: [from.id, to.id] } } });
  const ids = [from, to].map((b) => {
    const r = rows.find((x) => x.branchId === b.id);
    if (!r)
      throw new StockError(`Setting Perkiraan "Transfer antar cabang (TR_ANTAR)" belum diatur untuk cabang ${b.code}.`);
    return r.accountId;
  });
  if (ids[0] !== ids[1])
    throw new StockError(`Akun "Transfer antar cabang (TR_ANTAR)" di cabang ${from.code} dan ${to.code} harus sama.`);
  return ids[0];
}

/** Posting transfer. Dalam cabang: selesai saat itu juga. Antar cabang: barang berangkat dan menunggu diterima. */
export async function postTransfer(tx: Tx, ctx: StockCtx, id: number): Promise<{ number: string; received: boolean }> {
  const { branch } = ctx;
  const doc = await lockStockDraft(tx, ctx, "TRANSFER", id);
  const { id: fromWarehouseId } = await ownWarehouse(tx, branch.id, doc.fromWarehouseId!);
  const target = await targetWarehouse(tx, fromWarehouseId, doc.toWarehouseId!);
  const local = target.branchId === branch.id;
  if (!local) await bridgeAccount(tx, branch, target.branch);
  const toWarehouseId = local ? target.id : await transitOf(tx, branch);
  const { date, lines } = await settleStockDraft(tx, ctx, doc, [fromWarehouseId, toWarehouseId]);
  await requireStock(tx, fromWarehouseId, lines);
  await postStockTransfer(tx, {
    branch,
    refType: SEND,
    refNo: doc.number,
    date,
    lines: lines.map((l) => ({
      itemId: l.itemId,
      fromWarehouseId,
      toWarehouseId,
      qty: l.baseQty,
      stockLineId: l.lineId,
      serials: l.serials,
    })),
  });
  await tx.stockDocument.update({
    where: { id },
    data: { status: "POSTED", date, ...(local ? { receivedAt: date, receivedById: ctx.userId } : {}) },
  });
  return { number: doc.number, received: local };
}

/** Kunci kiriman yang menuju cabang ini dan masih di jalan. */
async function lockIncoming(tx: Tx, ctx: StockCtx, id: number) {
  await advisoryLock(tx, `stockdoc:${id}`);
  const doc = await tx.stockDocument.findFirst({
    where: {
      id,
      type: SEND,
      status: { not: "DRAFT" },
      branchId: { not: ctx.branch.id },
      toWarehouse: { branchId: ctx.branch.id },
    },
    include: { lines: { orderBy: { id: "asc" } }, branch: true, toWarehouse: true },
  });
  if (!doc) throw new StockError("Kiriman tidak ditemukan.");
  if (doc.status === "VOID") throw new StockError(`Kiriman ${doc.number} sudah dibatalkan atau ditolak.`);
  if (doc.receivedAt) throw new StockError(`Kiriman ${doc.number} sudah diterima.`);
  return doc;
}

/** Terima seluruh kiriman: barang keluar dari transit pengirim dan masuk ke gudang tujuan dengan biaya dan tanggal lapisan asalnya. */
export async function receiveTransfer(tx: Tx, ctx: StockCtx, id: number): Promise<{ number: string }> {
  const { branch } = ctx;
  const doc = await lockIncoming(tx, ctx, id);
  const sender = toRef(doc.branch);
  const { id: toWarehouseId } = await ownWarehouse(tx, branch.id, doc.toWarehouseId!);
  const bridge = await bridgeAccount(tx, sender, branch);
  const transit = await transitOf(tx, sender);
  // penerimaan menulis nomor jurnal di dua cabang; bergantian supaya kiriman A ke B dan B ke A tidak saling menunggu
  await advisoryLock(tx, "terima-antar-cabang");
  await lockStock(
    tx,
    doc.lines.flatMap((l) => [transit, toWarehouseId].map((warehouseId) => ({ itemId: l.itemId, warehouseId }))),
  );
  const date = new Date(); // setelah kunci, lihat settleStockDraft
  const r = await postStockTransfer(tx, {
    branch,
    otherBranchId: sender.id,
    refType: RECEIVE,
    refNo: doc.number,
    date,
    lines: doc.lines.map((l) => ({
      itemId: l.itemId,
      fromWarehouseId: transit,
      toWarehouseId,
      qty: l.qty.mul(l.conversion),
      stockLineId: l.id,
      serials: l.serialNos,
      preferLayer: { refType: SEND, refNo: doc.number, unitCost: new D(0) },
    })),
  });
  const itemIds = doc.lines.map((l) => l.itemId);
  const from = await itemAccounts(tx, sender.id, itemIds);
  const to = await itemAccounts(tx, branch.id, itemIds);
  const out: JournalLineInput[] = [];
  const into: JournalLineInput[] = [];
  for (const d of r.done) {
    out.push(
      { accountId: bridge, debit: d.totalCost },
      { accountId: from.get(d.itemId)!.inventory, credit: d.totalCost },
    );
    into.push({ accountId: to.get(d.itemId)!.inventory, debit: d.valueIn }, { accountId: bridge, credit: d.totalCost });
    const round = d.totalCost.sub(d.valueIn); // beda pembulatan sen, supaya akun persediaan tetap sama dengan nilai stok
    if (!round.isZero())
      into.push({
        accountId: to.get(d.itemId)!.cogs,
        ...(round.isPositive() ? { debit: round } : { credit: round.neg() }),
      });
  }
  await postJournal(tx, {
    branch: sender,
    date,
    refType: SEND,
    refNo: doc.number,
    note: `Transfer ${doc.number} diterima cabang ${branch.code}`,
    lines: out,
  });
  await postJournal(tx, {
    branch,
    date,
    refType: RECEIVE,
    refNo: doc.number,
    note: `Terima transfer ${doc.number} dari cabang ${sender.code}`,
    lines: into,
  });
  await tx.stockDocument.update({ where: { id }, data: { receivedAt: date, receivedById: ctx.userId } });
  return { number: doc.number };
}

async function returnGoods(
  tx: Tx,
  branch: BranchRef,
  doc: { id: number; number: string },
  userId: number,
  reason: string,
) {
  const moved = await tx.stockMovement.findMany({
    where: { refType: SEND, refNo: doc.number },
    select: { itemId: true, warehouseId: true },
  });
  await lockStock(tx, moved);
  const date = new Date();
  await voidStock(tx, { branch, refType: SEND, refNo: doc.number, date });
  await tx.stockDocument.update({
    where: { id: doc.id },
    data: { status: "VOID", voidedAt: date, voidedById: userId, voidReason: reason },
  });
}

/** Penerima menolak seluruh kiriman: barang kembali ke gudang asal dengan biaya semula. */
export async function rejectTransfer(tx: Tx, ctx: StockCtx, id: number, reason: string): Promise<void> {
  const doc = await lockIncoming(tx, ctx, id);
  await returnGoods(tx, toRef(doc.branch), doc, ctx.userId, `Ditolak cabang ${ctx.branch.code}: ${reason}`);
}

/** Pengirim membatalkan. Kiriman antar cabang yang sudah diterima tidak bisa ditarik; cabang penerima membuat transfer balik. */
export async function voidTransfer(tx: Tx, ctx: StockCtx, id: number, reason: string): Promise<void> {
  const doc = await lockStockDoc(tx, ctx, "TRANSFER", id);
  if (doc.status !== "POSTED")
    throw new StockError(
      `Transfer ${doc.number} ${doc.status === "VOID" ? "sudah dibatalkan atau ditolak" : "belum diposting"}.`,
    );
  await assertVoidable(tx, ctx.branch, doc.date);
  const target = await tx.warehouse.findUniqueOrThrow({
    where: { id: doc.toWarehouseId! },
    select: { branchId: true },
  });
  if (target.branchId !== ctx.branch.id && doc.receivedAt)
    throw new StockError(
      `Transfer ${doc.number} sudah diterima cabang tujuan. Minta cabang itu membuat transfer balik.`,
    );
  await returnGoods(tx, ctx.branch, doc, ctx.userId, reason);
}
