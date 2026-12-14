// Hitung ulang FIFO untuk transaksi bertanggal mundur (Modul 4 Tugas 11), satu item di satu gudang.
// Nilai gerakan stok lama TIDAK diubah, karena itulah angka yang sudah dijurnal. Pengeluaran yang biayanya berubah dicatat seperti
// penjualan stok minus yang sudah ditutup: `unitCost` tetap biaya lama, `coveredCost` biaya nyata, dan selisihnya dijurnal.
// Retur, pembatalan, dan laporan sudah mengenal bentuk itu.
// Bagian yang belum tertutup tetap memakai biaya lamanya sebagai biaya sementara, sampai barangnya masuk.
import { Prisma } from "../../generated/prisma/client";
import { StockError } from "./stock-error";

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;
type Tx = Prisma.TransactionClient;

const zero = new D(0);
const round2 = (v: Dec) => v.toDecimalPlaces(2, D.ROUND_HALF_UP);
const MAX_LATER = 1000;
/** Dokumen yang tidak boleh membuat stok minus; penjualan boleh. */
const NO_MINUS = ["ITEM_OUT", "OPNAME", "POINT_REDEEM"];

/** Selisih HPP bertanda (positif = HPP naik) pada tanggal transaksi yang biayanya berubah. */
export type Recost = { date: Date; amount: Dec };
type Slice = { layerId: number; qty: Dec; cost: Dec };
type Layer = { id: number; date: Date; cost: Dec; rem: Dec; stored: Dec };
type Usage = { id: number; layerId: number | null; qty: Dec; unitCost: Dec; coveredQty: Dec; coveredCost: Dec };
/** Satu pengeluaran yang biayanya disusun ulang. base = bagian yang ditutup lapisan sebelum tanggal ini dan tidak berubah. */
type Target = {
  date: Date;
  usages: Usage[];
  open: Dec;
  slices: Slice[];
  base: { qty: Dec; cost: Dec };
  oldCovers: number[];
};

/** Barang yang sudah dihitung di stok opname setelah tanggal ini tidak boleh berubah jumlahnya dari belakang. */
export async function assertNotCounted(tx: Tx, p: { itemId: number; warehouseId: number; date: Date; code: string }) {
  if (Date.now() - p.date.getTime() < 60_000) return; // transaksi sekarang, tidak mungkin ada opname sesudahnya
  const counted = await tx.stockDocument.findFirst({
    where: {
      type: "OPNAME",
      status: "POSTED",
      date: { gt: p.date },
      lines: { some: { itemId: p.itemId } },
      OR: [{ fromWarehouseId: p.warehouseId }, { toWarehouseId: p.warehouseId }],
    },
    select: { number: true },
  });
  if (counted)
    throw new StockError(
      `Item ${p.code}: stoknya sudah dihitung di opname ${counted.number} setelah tanggal ini, jadi transaksi bertanggal mundur ditolak.`,
    );
}

/**
 * Susun keadaan lapisan tepat sesudah `date`, lalu siap mengulang semua transaksi sesudahnya.
 * Ditolak bila di antaranya ada retur, pembatalan, transfer, atau nomor seri. Pemanggil wajib sudah memegang lockStock.
 */
export async function openReplay(tx: Tx, p: { itemId: number; warehouseId: number; date: Date; code: string }) {
  const pair = { itemId: p.itemId, warehouseId: p.warehouseId };
  const refuse = (why: string) => {
    throw new StockError(`Item ${p.code}: tanggal mundur ditolak karena ${why}.`);
  };
  const item = await tx.item.findUniqueOrThrow({ where: { id: p.itemId }, select: { useSerial: true } });
  if (item.useSerial) refuse("barang bernomor seri sudah punya transaksi setelah tanggal ini");
  const later = await tx.stockMovement.findMany({
    where: { ...pair, date: { gt: p.date } },
    include: { usages: { orderBy: { id: "asc" } } },
    orderBy: [{ date: "asc" }, { id: "asc" }],
    take: MAX_LATER + 1,
  });
  if (later.length > MAX_LATER) refuse(`sudah ada lebih dari ${MAX_LATER} transaksi stok setelah tanggal ini`);
  for (const m of later) {
    if (m.refType.endsWith("_VOID")) refuse(`ada pembatalan ${m.refNo} setelah tanggal ini`);
    if (m.refType === "PURCHASE_RETURN" || m.usages.some((u) => u.sourceUsageId !== null))
      refuse(`ada retur ${m.refNo} setelah tanggal ini`);
    if (m.qty.lt(0) && !m.usages.reduce((s, u) => s.add(u.qty), m.qty).isZero())
      refuse(`rincian biaya ${m.refNo} tidak lengkap`);
  }
  const moved = await tx.$queryRaw<{ refNo: string }[]>`
    SELECT a."refNo" FROM "StockMovement" a JOIN "StockMovement" b
      ON b."refType" = a."refType" AND b."refNo" = a."refNo" AND b."itemId" = a."itemId" AND sign(b."qty") <> sign(a."qty")
    WHERE a."itemId" = ${p.itemId} AND a."warehouseId" = ${p.warehouseId} AND a."date" > ${p.date} LIMIT 1`;
  if (moved.length > 0) refuse(`ada transfer ${moved[0].refNo} setelah tanggal ini`);

  // lapisan sebelum dan sesudah tanggal ini; lapisan memakai jenis dan nomor dokumen yang sama dengan gerakannya
  const refOf = (x: { refType: string; refNo: string }) => `${x.refType}|${x.refNo}`;
  const incoming = new Map<string, { date: Date; id: number }>();
  for (const m of later) if (m.qty.gt(0) && !incoming.has(refOf(m))) incoming.set(refOf(m), { date: m.date, id: m.id });
  const rows = await tx.stockLayer.findMany({ where: pair, orderBy: { id: "asc" } });
  const costOf = new Map(rows.map((l) => [l.id, l.unitCost]));
  const isLater = new Set(rows.filter((l) => incoming.has(refOf(l))).map((l) => l.id));

  const laterUsages = later.flatMap((m) => m.usages);
  const laterIds = new Set(laterUsages.map((u) => u.id));
  const covers = await tx.stockCover.findMany({ where: { layer: pair }, orderBy: { id: "asc" } });
  // kembalikan pemakaian lapisan oleh transaksi sesudah tanggal ini
  const back = new Map<number, Dec>();
  const give = (id: number, qty: Dec) => back.set(id, (back.get(id) ?? zero).add(qty));
  for (const u of laterUsages) if (u.layerId !== null) give(u.layerId, u.qty);
  for (const c of covers) if (laterIds.has(c.usageId)) give(c.layerId, c.qty);

  const layers: Layer[] = rows
    .filter((l) => !isLater.has(l.id))
    .map((l) => ({
      id: l.id,
      date: l.date,
      cost: l.unitCost,
      stored: l.qtyRemaining,
      rem: l.qtyRemaining.add(back.get(l.id) ?? zero),
    }));

  // penjualan stok minus sebelum tanggal ini yang baru ditutup sesudahnya, atau belum ditutup sama sekali
  const early = await tx.stockLayerUsage.findMany({
    where: { layerId: null, qty: { gt: 0 }, movement: { ...pair, date: { lte: p.date } } },
    include: { movement: { select: { date: true } } },
  });
  const returned = await tx.stockLayerUsage.findMany({
    where: { sourceUsageId: { in: early.map((u) => u.id) }, layerId: null },
  });
  const queue: Target[] = [];
  for (const u of early.sort((a, b) => a.movement.date.getTime() - b.movement.date.getTime() || a.id - b.id)) {
    const mine = covers.filter((c) => c.usageId === u.id && isLater.has(c.layerId));
    const undone = mine.reduce((s, c) => s.add(c.qty), zero);
    const open = returned
      .filter((r) => r.sourceUsageId === u.id)
      .reduce((s, r) => s.add(r.qty), u.qty.sub(u.coveredQty).add(undone));
    if (open.lte(0)) continue;
    queue.push({
      date: p.date,
      usages: [u],
      open,
      slices: [],
      base: {
        qty: u.coveredQty.sub(undone),
        cost: mine.reduce((s, c) => s.sub(round2(c.qty.mul(costOf.get(c.layerId)!))), u.coveredCost),
      },
      oldCovers: mine.map((c) => c.id),
    });
  }

  // penutupan stok minus lama (sebelum tabel StockCover ada) tidak tercatat lapisannya: keadaannya tidak bisa disusun
  const net = await tx.stockMovement.aggregate({ _sum: { qty: true }, where: { ...pair, date: { lte: p.date } } });
  const rebuilt = layers.reduce((s, l) => s.add(l.rem), zero).sub(queue.reduce((s, t) => s.add(t.open), zero));
  if (!rebuilt.eq(net._sum.qty ?? 0) || layers.some((l) => l.rem.isNegative()))
    refuse("rincian penutupan stok minus yang lama tidak lengkap");

  const sortLayers = () => layers.sort((a, b) => a.date.getTime() - b.date.getTime() || a.id - b.id);
  sortLayers();
  const take = (qty: Dec): { slices: Slice[]; short: Dec } => {
    const slices: Slice[] = [];
    let need = qty;
    for (const l of layers) {
      if (need.isZero()) break;
      const n = D.min(l.rem, need);
      if (n.lte(0)) continue;
      l.rem = l.rem.sub(n);
      need = need.sub(n);
      slices.push({ layerId: l.id, qty: n, cost: l.cost });
    }
    return { slices, short: need };
  };
  /** Barang masuk menutup kekurangan tertua lebih dulu, sisanya menjadi lapisan. */
  const add = (l: Omit<Layer, "rem" | "stored"> & { qty: Dec; stored: Dec }) => {
    const layer: Layer = { id: l.id, date: l.date, cost: l.cost, stored: l.stored, rem: l.qty };
    for (const t of queue) {
      if (layer.rem.isZero()) break;
      const n = D.min(t.open, layer.rem);
      if (n.lte(0)) continue;
      t.open = t.open.sub(n);
      layer.rem = layer.rem.sub(n);
      t.slices.push({ layerId: l.id, qty: n, cost: l.cost });
    }
    layers.push(layer);
    sortLayers();
  };

  /** Ulangi transaksi sesudahnya, simpan hasilnya, dan kembalikan selisih HPP-nya. own = kekurangan pengeluaran baru ini sendiri. */
  const finish = async (own?: Usage): Promise<Recost[]> => {
    if (own)
      queue.push({
        date: p.date,
        usages: [own],
        open: own.qty,
        slices: [],
        base: { qty: zero, cost: zero },
        oldCovers: [],
      });
    const outs: Target[] = [];
    const events = [
      ...rows
        .filter((l) => isLater.has(l.id))
        .map((l) => ({ ...incoming.get(refOf(l))!, layer: l, out: null as (typeof later)[number] | null })),
      ...later.filter((m) => m.qty.lt(0)).map((m) => ({ date: m.date, id: m.id, layer: null, out: m })),
    ].sort((a, b) => a.date.getTime() - b.date.getTime() || a.id - b.id || (a.layer?.id ?? 0) - (b.layer?.id ?? 0));
    for (const e of events) {
      if (e.layer) {
        const l = e.layer;
        add({ id: l.id, date: l.date, cost: l.unitCost, qty: l.qtyIn, stored: l.qtyRemaining });
        continue;
      }
      const m = e.out!;
      const r = take(m.qty.neg());
      if (r.short.gt(0) && NO_MINUS.includes(m.refType))
        refuse(`stok menjadi tidak cukup untuk ${m.refNo} yang tercatat setelahnya`);
      const ids = new Set(m.usages.map((u) => u.id));
      const t: Target = {
        date: m.date,
        usages: m.usages,
        open: r.short,
        slices: r.slices,
        base: { qty: zero, cost: zero },
        oldCovers: covers.filter((c) => ids.has(c.usageId)).map((c) => c.id),
      };
      outs.push(t);
      queue.push(t);
    }

    const recosts: Recost[] = [];
    for (const t of queue) {
      const amount = await store(t);
      if (!amount.isZero()) recosts.push({ date: t.date, amount });
    }
    for (const l of layers)
      if (!l.rem.eq(l.stored)) await tx.stockLayer.update({ where: { id: l.id }, data: { qtyRemaining: l.rem } });
    return recosts;
  };

  /** Bagikan biaya nyata ke usage menurut urutannya. Usage yang tetap mengambil lapisan yang sama tidak disentuh. */
  const store = async (t: Target): Promise<Dec> => {
    if (t.oldCovers.length > 0) await tx.stockCover.deleteMany({ where: { id: { in: t.oldCovers } } });
    const left = t.slices.map((s) => ({ ...s }));
    let change = zero;
    for (const u of t.usages) {
      let need = u.qty.sub(t.base.qty);
      const mine: Slice[] = [];
      while (need.gt(0) && left.length > 0) {
        const n = D.min(left[0].qty, need);
        mine.push({ ...left[0], qty: n });
        need = need.sub(n);
        left[0].qty = left[0].qty.sub(n);
        if (left[0].qty.isZero()) left.shift();
      }
      if (u.layerId !== null && mine.length === 1 && mine[0].layerId === u.layerId && mine[0].qty.eq(u.qty)) continue;
      const coveredQty = mine.reduce((s, x) => s.add(x.qty), t.base.qty);
      const coveredCost = mine.reduce((s, x) => s.add(round2(x.qty.mul(x.cost))), t.base.cost);
      const diff = (qty: Dec, cost: Dec) => cost.sub(round2(qty.mul(u.unitCost)));
      const before = u.layerId === null ? diff(u.coveredQty, u.coveredCost) : zero;
      change = change.add(diff(coveredQty, coveredCost)).sub(before);
      if (u.layerId !== null || !coveredQty.eq(u.coveredQty) || !coveredCost.eq(u.coveredCost))
        await tx.stockLayerUsage.update({ where: { id: u.id }, data: { layerId: null, coveredQty, coveredCost } });
      if (mine.length > 0)
        await tx.stockCover.createMany({
          data: mine.map((x) => ({ usageId: u.id, layerId: x.layerId, qty: x.qty })),
        });
    }
    return change;
  };

  return { take, add, finish, mayGoMinus: (refType: string) => !NO_MINUS.includes(refType) };
}
