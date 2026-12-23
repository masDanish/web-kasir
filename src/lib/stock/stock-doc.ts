// Dokumen persediaan berformulir (Modul 8): item masuk, item keluar, dan draf transfer.
// Draf disimpan di sini; efek stok dan jurnal memakai mesin Modul 4. Opname ada di stock-opname.ts, kirim dan terima di stock-send.ts.
import { Prisma } from "../../generated/prisma/client";
import { assertVoidable, mappedAccounts, postJournal, reverseJournal, type BranchRef } from "../accounting/journal";
import { controlAccounts } from "../accounting/finance";
import { advisoryLock } from "../core/lock";
import { nextNumber } from "../core/numbering";
import { localDate } from "../core/dates";
import { isLimited } from "../core/limit-scope";
import { documentDate, guardAccounts, inputDate, readMoney } from "../purchase/purchase";
import { explodeAssembly } from "../catalog/assembly";
import { loadAssemblyParts } from "../catalog/assembly-parts";
import { readSerials } from "./serial";
import { lockStock, postStockIn, postStockOut, StockError } from "./stock";
import { itemAccounts } from "./stock-journal";
import { voidStock } from "./stock-return";

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;
type Tx = Prisma.TransactionClient;

export type StockCtx = { branch: BranchRef; userId: number };
export type FormType = "ITEM_IN" | "ITEM_OUT" | "TRANSFER";
export type StockDocType = FormType | "OPNAME" | "POINT_REDEEM";
export const STOCK_DOC: Record<StockDocType, { label: string; numberCode: string }> = {
  ITEM_IN: { label: "Item masuk", numberCode: "IM" },
  ITEM_OUT: { label: "Item keluar", numberCode: "IK" },
  TRANSFER: { label: "Transfer", numberCode: "TR" },
  OPNAME: { label: "Opname", numberCode: "OP" },
  POINT_REDEEM: { label: "Tukar poin", numberCode: "TP" },
};
export const MAX_STOCK_LINES = 200;

export type StockLineInput = {
  itemUnitId: number;
  qty: string;
  cost: string; // per satuan yang dipilih, hanya item masuk
  serials?: string[]; // boleh belum lengkap selama draf
};
export type StockDraftInput = {
  warehouseId: number;
  toWarehouseId: number | null;
  date: string;
  note: string | null;
  /** akun lawan persediaan; null = Setting Perkiraan. Transfer tidak memakainya. */
  counterAccountId?: number | null;
  lines: StockLineInput[];
};

const isId = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0 && v <= 2147483647;
const round2 = (v: Dec) => v.toDecimalPlaces(2, D.ROUND_HALF_UP);

export const readNote = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 200) || null : null);
/** Akun lawan dari browser; kosong atau 0 = ikut Setting Perkiraan. */
export function readAccountId(v: unknown): number | null {
  if (v === undefined || v === null || v === "" || Number(v) === 0) return null;
  if (!isId(Number(v))) throw new StockError("Akun lawan tidak valid.");
  return Number(v);
}

/** Akun yang boleh menjadi lawan persediaan: bukan akun induk, dan bukan akun hutang, piutang, uang muka, atau persediaan. */
export async function counterAccounts(db: Tx, branchId: number) {
  const control = await controlAccounts(db, branchId);
  return (
    await db.account.findMany({
      where: { active: true, isGroup: false },
      select: { id: true, code: true, name: true },
      orderBy: { code: "asc" },
    })
  ).filter((a) => !control.has(a.id));
}

/** Pastikan akun pilihan pengguna masih boleh dipakai. Diperiksa saat disimpan dan saat diposting. */
async function checkCounter(tx: Tx, branchId: number, id: number): Promise<number> {
  const a = await tx.account.findUnique({ where: { id } });
  if (!a) throw new StockError("Akun lawan tidak ditemukan. Muat ulang halaman.");
  if (a.isGroup || !a.active)
    throw new StockError(`Akun ${a.code} ${a.name} ${a.isGroup ? "adalah akun induk" : "nonaktif"}. Pilih akun lain.`);
  const kind = (await controlAccounts(tx, branchId)).get(id);
  if (kind) throw new StockError(`Akun ${a.code} ${a.name} adalah akun ${kind}, tidak bisa menjadi akun lawan.`);
  return id;
}

/** Akun lawan jurnal: pilihan di dokumen, atau kunci Setting Perkiraan. */
export async function counterOf(tx: Tx, branchId: number, chosen: number | null, key: string): Promise<number> {
  return chosen === null ? (await mappedAccounts(tx, branchId, [key]))[key] : checkCounter(tx, branchId, chosen);
}

/** Jumlah dari browser: teks, 0 sampai 9 digit, maksimal 4 desimal. */
export function readStockQty(v: unknown, where: string, zero = false): string {
  if (typeof v !== "string" || !/^\d{1,9}(\.\d{1,4})?$/.test(v) || (!zero && new D(v).isZero())) {
    throw new StockError(`${where}: jumlah harus ${zero ? "0 atau lebih" : "lebih dari 0"}, maksimal 4 angka desimal.`);
  }
  return v;
}

export function parseStockLines(raw: unknown, type: FormType): StockLineInput[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new StockError("Belum ada barang.");
  if (raw.length > MAX_STOCK_LINES) throw new StockError(`Maksimal ${MAX_STOCK_LINES} baris per dokumen.`);
  return raw.map((x: unknown, i) => {
    const l = (typeof x === "object" && x !== null ? x : {}) as Record<string, unknown>;
    if (!isId(l.itemUnitId)) throw new StockError(`Baris ${i + 1}: pilih item dan satuannya.`);
    return {
      itemUnitId: l.itemUnitId,
      qty: readStockQty(l.qty, `Baris ${i + 1}`),
      cost: type === "ITEM_IN" ? readMoney(l.cost, `Baris ${i + 1}: harga pokok`) : "0",
      serials: readSerials(l.serials, `Baris ${i + 1}`),
    };
  });
}

/** Periksa satu formulir lengkap dari browser. Field lain (misalnya nilai) sengaja dibuang. */
export function parseStockDraft(raw: unknown, type: FormType): StockDraftInput {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  if (!isId(r.warehouseId)) throw new StockError("Pilih gudang.");
  if (type === "TRANSFER" && !isId(r.toWarehouseId)) throw new StockError("Pilih gudang tujuan.");
  if (typeof r.date !== "string") throw new StockError("Tanggal tidak valid.");
  return {
    warehouseId: r.warehouseId,
    toWarehouseId: type === "TRANSFER" ? (r.toWarehouseId as number) : null,
    date: r.date,
    note: readNote(r.note),
    counterAccountId: type === "TRANSFER" ? null : readAccountId(r.counterAccountId),
    lines: parseStockLines(r.lines, type),
  };
}

// unitCost per satuan dasar; value = nilai barang masuk; assembly = barang rakitan (hanya item keluar)
export type StockLoaded = {
  itemId: number;
  code: string;
  conversion: Dec;
  baseQty: Dec;
  unitCost: Dec;
  value: Dec;
  assembly: boolean;
};

/** Muat item, tolak yang tidak bisa punya stok, dan ubah jumlah ke satuan dasar. Hasil searah dengan lines. */
export async function loadStockLines(
  db: Tx,
  lines: StockLineInput[],
  opts: { assembly?: boolean } = {},
): Promise<StockLoaded[]> {
  const units = await db.itemUnit.findMany({
    where: { id: { in: [...new Set(lines.map((l) => l.itemUnitId))] } },
    include: { item: true },
  });
  const byId = new Map(units.map((u) => [u.id, u]));
  return lines.map((l, i) => {
    const u = byId.get(l.itemUnitId);
    if (!u) throw new StockError(`Baris ${i + 1}: satuan item tidak ditemukan.`);
    checkStockItem(u.item, opts.assembly);
    if (!u.item.useSerial && l.serials?.length) throw new StockError(`Item ${u.item.code} tidak memakai nomor seri.`);
    const baseQty = new D(l.qty).mul(u.conversion);
    if (!baseQty.eq(baseQty.toDecimalPlaces(4)))
      throw new StockError(`Item ${u.item.code}: jumlah dalam satuan dasar maksimal 4 desimal.`);
    const unitCost = new D(l.cost).div(u.conversion).toDecimalPlaces(6, D.ROUND_HALF_UP);
    return {
      itemId: u.itemId,
      code: u.item.code,
      conversion: u.conversion,
      baseQty,
      unitCost,
      value: round2(baseQty.mul(unitCost)),
      assembly: u.item.type === "ASSEMBLY",
    };
  });
}

/** Item yang boleh ada di dokumen stok. Rakitan hanya di item keluar (Data Rakitan iPOS): yang keluar komponennya. */
export function checkStockItem(item: { code: string; active: boolean; type: string }, assembly = false): void {
  if (!item.active) throw new StockError(`Item ${item.code} nonaktif.`);
  if (item.type === "ASSEMBLY" && assembly) return;
  if (item.type !== "GOODS") throw new StockError(`Item ${item.code} bukan barang, tidak memiliki stok.`);
}

/** Gudang aktif milik cabang ini. Gudang transit selalu nonaktif, jadi ikut tertolak. */
export async function ownWarehouse(db: Tx, branchId: number, id: number) {
  const w = await db.warehouse.findFirst({
    where: { id, branchId, isTransit: false },
    select: { id: true, name: true, active: true, branchId: true },
  });
  if (!w) throw new StockError("Gudang tidak ditemukan atau bukan milik cabang ini.");
  if (!w.active) throw new StockError(`Gudang ${w.name} nonaktif.`);
  return w;
}

/** Gudang tujuan transfer boleh di cabang lain, asal gudang dan cabangnya aktif. */
export async function targetWarehouse(db: Tx, fromId: number, toId: number) {
  if (fromId === toId) throw new StockError("Gudang asal dan tujuan tidak boleh sama.");
  const w = await db.warehouse.findFirst({ where: { id: toId, isTransit: false }, include: { branch: true } });
  if (!w) throw new StockError("Gudang tujuan tidak ditemukan.");
  if (!w.active || !w.branch.active) throw new StockError(`Gudang tujuan ${w.name} nonaktif.`);
  return w;
}

const include = { lines: { orderBy: { id: "asc" as const } } };
export type StockDoc = Prisma.StockDocumentGetPayload<{ include: typeof include }>;

/** Kunci satu dokumen milik cabang ini. Dua aksi pada dokumen yang sama berjalan bergantian. */
export async function lockStockDoc(tx: Tx, ctx: StockCtx, type: StockDocType, id: number): Promise<StockDoc> {
  await advisoryLock(tx, `stockdoc:${id}`);
  const doc = await tx.stockDocument.findFirst({ where: { id, type, branchId: ctx.branch.id }, include });
  if (!doc) throw new StockError(`${STOCK_DOC[type].label} tidak ditemukan.`);
  return doc;
}
export async function lockStockDraft(tx: Tx, ctx: StockCtx, type: StockDocType, id: number): Promise<StockDoc> {
  const doc = await lockStockDoc(tx, ctx, type, id);
  if (doc.status !== "DRAFT")
    throw new StockError(`${STOCK_DOC[type].label} ${doc.number} sudah diposting atau dibatalkan.`);
  return doc;
}

/** Role yang tidak boleh melihat harga pokok tidak mengisinya: dipakai harga draf lama, atau harga pokok master. */
async function fillCosts(tx: Tx, lines: StockLineInput[], before: StockDoc | null): Promise<void> {
  const units = await tx.itemUnit.findMany({
    where: { id: { in: lines.map((l) => l.itemUnitId) } },
    include: { item: { select: { costPrice: true } } },
  });
  for (const l of lines) {
    const u = units.find((x) => x.id === l.itemUnitId);
    const old = before?.lines.find((x) => x.itemUnitId === l.itemUnitId);
    if (old) l.cost = old.cost.toFixed(2);
    else if (u) l.cost = (u.cost.isZero() ? u.item.costPrice.mul(u.conversion) : u.cost).toFixed(2);
  }
}

/** Simpan draf baru atau ganti isi draf lama. Kunci klien yang sama mengembalikan dokumen yang sudah tersimpan. */
export async function saveStockDraft(
  tx: Tx,
  ctx: StockCtx,
  type: FormType,
  p: { id: number | null; clientKey: string; input: StockDraftInput },
): Promise<{ id: number; number: string }> {
  const { input } = p;
  let before: StockDoc | null = null;
  if (p.id === null) {
    await advisoryLock(tx, `stok:${p.clientKey}`);
    const old = await tx.stockDocument.findUnique({
      where: { clientKey: p.clientKey },
      select: { id: true, number: true, type: true, branchId: true },
    });
    if (old) {
      if (old.type !== type || old.branchId !== ctx.branch.id)
        throw new StockError("Kunci dokumen sudah dipakai, muat ulang halaman.");
      return { id: old.id, number: old.number };
    }
  } else before = await lockStockDraft(tx, ctx, type, p.id);

  const date = inputDate(input.date, ctx.branch.timezone, before?.date);
  await ownWarehouse(tx, ctx.branch.id, input.warehouseId);
  if (type === "TRANSFER") await targetWarehouse(tx, input.warehouseId, input.toWarehouseId!);
  const counterAccountId = input.counterAccountId ?? null;
  guardAccounts({ counterAccountId }, { counterAccountId: before?.counterAccountId });
  if (counterAccountId !== null) await checkCounter(tx, ctx.branch.id, counterAccountId);
  if (type === "ITEM_IN" && isLimited("pokokmasuk")) await fillCosts(tx, input.lines, before);
  const loaded = await loadStockLines(tx, input.lines, { assembly: type === "ITEM_OUT" });
  const lines = input.lines.map((l, i) => ({
    itemId: loaded[i].itemId,
    itemUnitId: l.itemUnitId,
    qty: l.qty,
    cost: l.cost,
    conversion: loaded[i].conversion,
    serialNos: l.serials ?? [],
  }));
  const head = {
    date,
    note: input.note,
    counterAccountId,
    fromWarehouseId: type === "ITEM_IN" ? null : input.warehouseId,
    toWarehouseId: type === "ITEM_IN" ? input.warehouseId : input.toWarehouseId,
  };
  if (p.id !== null) {
    await tx.stockDocumentLine.deleteMany({ where: { stockDocumentId: p.id } });
    return tx.stockDocument.update({
      where: { id: p.id },
      data: { ...head, updatedById: ctx.userId, lines: { create: lines } },
      select: { id: true, number: true },
    });
  }
  const number = await nextNumber(tx, ctx.branch, STOCK_DOC[type].numberCode, date);
  return tx.stockDocument.create({
    data: {
      ...head,
      number,
      type,
      branchId: ctx.branch.id,
      userId: ctx.userId,
      clientKey: p.clientKey,
      lines: { create: lines },
    },
    select: { id: true, number: true },
  });
}

export async function deleteStockDraft(tx: Tx, ctx: StockCtx, type: StockDocType, id: number): Promise<void> {
  await lockStockDraft(tx, ctx, type, id);
  await tx.stockDocumentLine.deleteMany({ where: { stockDocumentId: id } });
  await tx.stockDocument.delete({ where: { id } });
}

/**
 * Muat ulang isi draf tepat sebelum diposting: item, konversi, dan gudang bisa berubah sejak disimpan.
 * Draf bertanggal hari ini memakai waktu posting, sama dengan faktur. Waktunya diambil SETELAH kunci stok dipegang;
 * bila sebelumnya, transaksi lain yang selesai lebih dulu membuat dokumen ini dianggap bertanggal mundur.
 */
export async function settleStockDraft(
  tx: Tx,
  ctx: StockCtx,
  doc: StockDoc,
  warehouseIds: number[],
  opts: { assembly?: boolean } = {},
): Promise<{ date: Date; lines: (StockLoaded & { lineId: number; serials: string[] })[] }> {
  if (doc.lines.length === 0) throw new StockError("Dokumen belum punya barang.");
  // rakitan: komponennya yang keluar, jadi komponen ikut dikunci
  const parts = opts.assembly
    ? await loadAssemblyParts(
        tx,
        doc.lines.map((l) => l.itemId),
      )
    : new Map();
  const itemIds = [
    ...new Set([...doc.lines.map((l) => l.itemId), ...[...parts.values()].flat().map((c) => c.componentId)]),
  ];
  await lockStock(
    tx,
    itemIds.flatMap((itemId) => warehouseIds.map((warehouseId) => ({ itemId, warehouseId }))),
  );
  const date = documentDate(localDate(doc.date, ctx.branch.timezone), ctx.branch.timezone);
  const loaded = await loadStockLines(
    tx,
    doc.lines.map((l) => ({ itemUnitId: l.itemUnitId, qty: l.qty.toString(), cost: l.cost.toFixed(2) })),
    opts,
  );
  for (const [i, l] of doc.lines.entries()) {
    if (!l.conversion.eq(loaded[i].conversion))
      await tx.stockDocumentLine.update({ where: { id: l.id }, data: { conversion: loaded[i].conversion } });
  }
  return { date, lines: loaded.map((l, i) => ({ ...l, lineId: doc.lines[i].id, serials: doc.lines[i].serialNos })) };
}

/** Tolak bila jumlah keluar melebihi saldo gudang. Baris dengan item yang sama dijumlahkan. Pemanggil sudah memegang lockStock. */
export async function requireStock(
  tx: Tx,
  warehouseId: number,
  lines: { itemId: number; code: string; baseQty: Dec }[],
): Promise<void> {
  const need = new Map<number, { code: string; qty: Dec }>();
  for (const l of lines)
    need.set(l.itemId, { code: l.code, qty: (need.get(l.itemId)?.qty ?? new D(0)).add(l.baseQty) });
  const have = new Map(
    (await tx.stockBalance.findMany({ where: { warehouseId, itemId: { in: [...need.keys()] } } })).map((b) => [
      b.itemId,
      b.qty,
    ]),
  );
  for (const [itemId, n] of need) {
    const stock = have.get(itemId) ?? new D(0);
    if (n.qty.gt(stock))
      throw new StockError(
        `Item ${n.code}: stok di gudang tidak cukup. Tersedia ${stock}, diminta ${n.qty} (satuan dasar).`,
      );
  }
}

/** Posting item masuk: lapisan FIFO baru. Dr Persediaan, Kr akun Item masuk. */
export async function postItemIn(tx: Tx, ctx: StockCtx, id: number): Promise<{ number: string }> {
  const doc = await lockStockDraft(tx, ctx, "ITEM_IN", id);
  const { id: warehouseId } = await ownWarehouse(tx, ctx.branch.id, doc.toWarehouseId!);
  const { date, lines } = await settleStockDraft(tx, ctx, doc, [warehouseId]);
  const ref = { branch: ctx.branch, refType: "ITEM_IN", refNo: doc.number, date };
  const r = await postStockIn(tx, {
    ...ref,
    lines: lines.map((l) => ({
      itemId: l.itemId,
      warehouseId,
      qty: l.baseQty,
      unitCost: l.unitCost,
      stockLineId: l.lineId,
      serials: l.serials,
    })),
  });
  const acc = await itemAccounts(
    tx,
    ctx.branch.id,
    lines.map((l) => l.itemId),
  );
  const counter = await counterOf(tx, ctx.branch.id, doc.counterAccountId, "IM_HPP");
  await postJournal(tx, {
    ...ref,
    note: `Item masuk ${doc.number}`,
    lines: [
      ...r.done.map((d) => ({ accountId: acc.get(d.itemId)!.inventory, debit: d.value })),
      { accountId: counter, credit: r.totalValue },
    ],
  });
  await tx.stockDocument.update({ where: { id }, data: { status: "POSTED", date } });
  return { number: doc.number };
}

/** Posting item keluar dengan biaya FIFO. Dr akun Item keluar, Kr Persediaan. Stok tidak boleh menjadi minus. */
type IssueLine = { itemId: number; code: string; baseQty: Dec; lineId: number; serials: string[] };

/**
 * Barang yang benar-benar keluar: baris rakitan diurai menjadi komponennya (bertingkat), seperti penjualan rakitan.
 * Komponen jasa dan non inventory tidak punya stok, jadi dilewati. Komponen bernomor seri ditolak: nomornya tidak bisa
 * dipilih dari baris rakitan [perlu dicek di iPOS].
 */
export async function issueLines(
  tx: Tx,
  lines: (StockLoaded & { lineId: number; serials: string[] })[],
): Promise<IssueLine[]> {
  const roots = lines.filter((l) => l.assembly);
  if (roots.length === 0) return lines;
  const parts = await loadAssemblyParts(
    tx,
    roots.map((l) => l.itemId),
  );
  const raw = lines.flatMap((l): { itemId: number; qty: Dec; lineId: number; serials: string[]; root?: string }[] => {
    if (!l.assembly) return [{ itemId: l.itemId, qty: l.baseQty, lineId: l.lineId, serials: l.serials }];
    if ((parts.get(l.itemId) ?? []).length === 0) throw new StockError(`Rakitan ${l.code} belum punya komponen.`);
    return [...explodeAssembly(parts, l.itemId, l.baseQty.toString())].map(([itemId, qty]) => ({
      itemId,
      qty,
      lineId: l.lineId,
      serials: [],
      root: l.code,
    }));
  });
  const items = new Map(
    (
      await tx.item.findMany({
        where: { id: { in: [...new Set(raw.map((r) => r.itemId))] } },
        select: { id: true, code: true, type: true, useSerial: true, active: true },
      })
    ).map((i) => [i.id, i]),
  );
  return raw.flatMap((r) => {
    const item = items.get(r.itemId)!;
    if (!r.root) return [{ itemId: r.itemId, code: item.code, baseQty: r.qty, lineId: r.lineId, serials: r.serials }];
    if (item.type === "ASSEMBLY") throw new StockError(`Rakitan ${item.code} belum punya komponen.`);
    if (item.type !== "GOODS") return [];
    if (item.useSerial)
      throw new StockError(
        `Komponen ${item.code} di rakitan ${r.root} memakai nomor seri. Keluarkan komponennya sendiri.`,
      );
    const baseQty = r.qty.toDecimalPlaces(4, D.ROUND_HALF_UP);
    return [{ itemId: r.itemId, code: item.code, baseQty, lineId: r.lineId, serials: [] }];
  });
}

export async function postItemOut(tx: Tx, ctx: StockCtx, id: number): Promise<{ number: string }> {
  const doc = await lockStockDraft(tx, ctx, "ITEM_OUT", id);
  const { id: warehouseId } = await ownWarehouse(tx, ctx.branch.id, doc.fromWarehouseId!);
  const { date, lines: docLines } = await settleStockDraft(tx, ctx, doc, [warehouseId], { assembly: true });
  const lines = await issueLines(tx, docLines);
  await requireStock(tx, warehouseId, lines);
  const ref = { branch: ctx.branch, refType: "ITEM_OUT", refNo: doc.number, date };
  const r = await postStockOut(tx, {
    ...ref,
    lines: lines.map((l) => ({
      itemId: l.itemId,
      warehouseId,
      qty: l.baseQty,
      stockLineId: l.lineId,
      serials: l.serials,
    })),
  });
  const acc = await itemAccounts(
    tx,
    ctx.branch.id,
    lines.map((l) => l.itemId),
  );
  const counter = await counterOf(tx, ctx.branch.id, doc.counterAccountId, "IK_HPP");
  await postJournal(tx, {
    ...ref,
    note: `Item keluar ${doc.number}`,
    lines: [
      ...r.done.map((d) => ({ accountId: acc.get(d.itemId)!.inventory, credit: d.totalCost })),
      { accountId: counter, debit: r.totalCost },
    ],
  });
  await tx.stockDocument.update({ where: { id }, data: { status: "POSTED", date } });
  return { number: doc.number };
}

/**
 * Batalkan item masuk, item keluar, opname, atau barang tukar poin: stok dan jurnal dibalik bertanggal sekarang.
 * Ditolak mesin stok bila barang yang dulu masuk sudah terpakai.
 */
export async function voidStockDoc(
  tx: Tx,
  ctx: StockCtx,
  type: "ITEM_IN" | "ITEM_OUT" | "OPNAME" | "POINT_REDEEM",
  id: number,
  reason: string,
): Promise<void> {
  const doc = await lockStockDoc(tx, ctx, type, id);
  if (doc.status !== "POSTED")
    throw new StockError(
      `${STOCK_DOC[type].label} ${doc.number} ${doc.status === "VOID" ? "sudah dibatalkan" : "belum diposting"}.`,
    );
  await assertVoidable(tx, ctx.branch, doc.date);
  const warehouseId = (doc.toWarehouseId ?? doc.fromWarehouseId)!;
  // item keluar rakitan menggerakkan komponennya, jadi yang dikunci adalah barang yang benar-benar bergerak
  const moved = await tx.stockMovement.findMany({
    where: { refType: type, refNo: doc.number },
    select: { itemId: true },
    distinct: ["itemId"],
  });
  await lockStock(
    tx,
    [...new Set([...doc.lines.map((l) => l.itemId), ...moved.map((m) => m.itemId)])].map((itemId) => ({
      itemId,
      warehouseId,
    })),
  );
  const date = new Date(); // setelah kunci, lihat settleStockDraft
  const ref = { branch: ctx.branch, refType: type, refNo: doc.number, date };
  // opname tanpa selisih tidak pernah menyentuh stok, jadi tidak ada yang dibalik
  if (await tx.stockPosting.findUnique({ where: { refType_refNo: { refType: type, refNo: doc.number } } })) {
    await voidStock(tx, ref);
    await reverseJournal(tx, ref);
  }
  await tx.stockDocument.update({
    where: { id },
    data: { status: "VOID", voidedAt: date, voidedById: ctx.userId, voidReason: reason },
  });
}
