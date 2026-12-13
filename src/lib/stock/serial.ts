// Nomor seri (Modul 10). Dipanggil mesin stok di transaksi yang sama, jadi jumlah serial di gudang selalu sama dengan stoknya.
// Serial tidak menentukan biaya: HPP tetap FIFO. Aturan sementara (belum terverifikasi di iPOS): satu serial per satuan dasar,
// wajib lengkap saat masuk, unik per item, huruf besar dan kecil dianggap sama, dan item berseri tidak bisa minus.
import { Prisma, type SerialStatus } from "../../generated/prisma/client";
import { advisoryLock } from "../core/lock";
import { StockError } from "./stock-error";

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;
type Tx = Prisma.TransactionClient;

export const MAX_SERIALS = 1000; // per baris
const SERIAL = /^[\x21-\x7E]{1,50}$/;

export const SERIAL_STATUS: Record<SerialStatus, string> = {
  IN_STOCK: "Di stok",
  SOLD: "Terjual",
  RETURNED: "Diretur ke supplier",
  OUT: "Keluar",
  CANCELLED: "Dibatalkan",
};

/** Daftar serial dari browser: huruf besar, tanpa spasi, tanpa nomor kembar. Jumlahnya diperiksa saat posting. */
export function readSerials(v: unknown, where: string, Err: new (m: string) => Error = StockError): string[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > MAX_SERIALS || !v.every((x) => typeof x === "string"))
    throw new Err(`${where}: daftar nomor seri tidak valid (maksimal ${MAX_SERIALS}).`);
  const list = (v as string[]).map((x) => x.trim().toUpperCase()).filter(Boolean);
  const bad = list.find((x) => !SERIAL.test(x) || /[,;]/.test(x));
  if (bad)
    throw new Err(
      `${where}: nomor seri "${bad.slice(0, 50)}" tidak valid (maksimal 50 huruf, tanpa spasi, koma, atau titik koma).`,
    );
  const twin = list.find((x, i) => list.indexOf(x) !== i);
  if (twin) throw new Err(`${where}: nomor seri ${twin} diisi lebih dari sekali.`);
  return list;
}

export type SerialRef = { refType: string; refNo: string; date: Date };
export type SerialLine = { itemId: number; warehouseId: number; qty: Dec | string; serials?: string[] };
type State = { status: SerialStatus; warehouseId: number | null };
type HistoryRow = State & { id: number; refType: string; refNo: string };

/**
 * Pisahkan baris yang itemnya berseri dan pastikan jumlah serialnya tepat.
 * Memegang kunci serial per item, diambil setelah kunci stok dan selalu urut.
 */
async function serialLines<T extends SerialLine>(
  tx: Tx,
  lines: T[],
): Promise<(T & { code: string; list: string[] })[]> {
  const items = new Map(
    (
      await tx.item.findMany({
        where: { id: { in: [...new Set(lines.map((l) => l.itemId))] } },
        select: { id: true, code: true, useSerial: true },
      })
    ).map((i) => [i.id, i]),
  );
  const found = lines.flatMap((l) => {
    const item = items.get(l.itemId);
    if (!item) return []; // ditolak mesin stok
    const list = l.serials ?? [];
    if (!item.useSerial) {
      if (list.length > 0) throw new StockError(`Item ${item.code} tidak memakai nomor seri.`);
      return [];
    }
    const qty = new D(l.qty);
    if (!qty.isInteger()) throw new StockError(`Item ${item.code} memakai nomor seri, jumlahnya harus bulat.`);
    if (!qty.eq(list.length))
      throw new StockError(`Item ${item.code}: perlu ${qty} nomor seri, baru diisi ${list.length}.`);
    return [{ ...l, code: item.code, list }];
  });
  await lockSerials(
    tx,
    found.map((l) => l.itemId),
  );
  return found;
}

/** Dipanggil lebih dulu bila satu dokumen memasukkan dan mengeluarkan serial sekaligus (opname), supaya urutannya tetap. */
export async function lockSerials(tx: Tx, itemIds: number[]) {
  for (const id of [...new Set(itemIds)].sort((a, b) => a - b)) await advisoryLock(tx, `serial:${id}`);
}

async function record(tx: Tx, ref: SerialRef, rows: { serialId: number; state: State }[]) {
  if (rows.length === 0) return;
  await tx.serialHistory.createMany({
    data: rows.map((r) => ({
      serialId: r.serialId,
      refType: ref.refType,
      refNo: ref.refNo,
      date: ref.date,
      note: "",
      status: r.state.status,
      warehouseId: r.state.warehouseId,
    })),
  });
}

const some = (list: string[]) => list.slice(0, 5).join(", ") + (list.length > 5 ? `, dan ${list.length - 5} lagi` : "");

/** Serial masuk gudang. Nomor baru dibuat; nomor lama hanya boleh masuk lagi bila sudah tidak ada di stok. */
export async function serialsIn(tx: Tx, ref: SerialRef, lines: SerialLine[]): Promise<void> {
  for (const l of await serialLines(tx, lines)) {
    const old = await tx.itemSerial.findMany({ where: { itemId: l.itemId, serialNo: { in: l.list } } });
    const still = old.filter((s) => s.status === "IN_STOCK").map((s) => s.serialNo);
    if (still.length > 0) throw new StockError(`Item ${l.code}: nomor seri ${some(still)} sudah ada di stok.`);
    const state: State = { status: "IN_STOCK", warehouseId: l.warehouseId };
    await tx.itemSerial.updateMany({ where: { id: { in: old.map((s) => s.id) } }, data: state });
    const known = new Set(old.map((s) => s.serialNo));
    const fresh = await tx.itemSerial.createManyAndReturn({
      data: l.list.filter((n) => !known.has(n)).map((serialNo) => ({ itemId: l.itemId, serialNo, ...state })),
      select: { id: true },
    });
    await record(
      tx,
      ref,
      [...old, ...fresh].map((s) => ({ serialId: s.id, state })),
    );
  }
}

/** Ambil serial yang benar-benar ada di gudang ini. */
async function inStock(tx: Tx, l: { itemId: number; warehouseId: number; code: string; list: string[] }) {
  const rows = await tx.itemSerial.findMany({ where: { itemId: l.itemId, serialNo: { in: l.list } } });
  const here = rows.filter((s) => s.status === "IN_STOCK" && s.warehouseId === l.warehouseId);
  if (here.length === l.list.length) return here;
  const bad = l.list.filter((n) => !here.some((s) => s.serialNo === n));
  const first = rows.find((s) => s.serialNo === bad[0]);
  const why = !first
    ? "tidak terdaftar"
    : first.status === "IN_STOCK"
      ? "ada di gudang lain"
      : `sudah ${SERIAL_STATUS[first.status].toLowerCase()}`;
  throw new StockError(`Item ${l.code}: nomor seri ${bad[0]} ${why}, tidak bisa dikeluarkan dari gudang ini.`);
}

const OUT_STATUS: Record<string, SerialStatus> = { SALE: "SOLD", POS_SALE: "SOLD", PURCHASE_RETURN: "RETURNED" };

/** Serial keluar dari gudang. Serial yang sudah keluar ditolak. Keadaan barunya menurut jenis dokumen. */
export async function serialsOut(tx: Tx, ref: SerialRef, lines: SerialLine[]): Promise<void> {
  for (const l of await serialLines(tx, lines)) {
    const rows = await inStock(tx, l);
    const state: State = { status: OUT_STATUS[ref.refType] ?? "OUT", warehouseId: null };
    await tx.itemSerial.updateMany({ where: { id: { in: rows.map((s) => s.id) } }, data: state });
    await record(
      tx,
      ref,
      rows.map((s) => ({ serialId: s.id, state })),
    );
  }
}

/** Serial pindah gudang, termasuk ke dan dari gudang transit. */
export async function serialsMove(
  tx: Tx,
  ref: SerialRef,
  lines: (SerialLine & { toWarehouseId: number })[],
): Promise<void> {
  for (const l of await serialLines(tx, lines)) {
    const rows = await inStock(tx, l);
    const state: State = { status: "IN_STOCK", warehouseId: l.toWarehouseId };
    await tx.itemSerial.updateMany({ where: { id: { in: rows.map((s) => s.id) } }, data: state });
    await record(
      tx,
      ref,
      rows.map((s) => ({ serialId: s.id, state })),
    );
  }
}

/**
 * Riwayat yang masih berlaku: pasangan dokumen dan pembatalannya saling menghapus.
 * rows urut dari yang terlama.
 */
export function liveHistory<T extends { refType: string; refNo: string }>(rows: T[]): T[] {
  const live: T[] = [];
  for (const r of rows) {
    if (!r.refType.endsWith("_VOID")) live.push(r);
    else {
      const base = r.refType.slice(0, -5);
      // pembatalan selalu membalik gerakan terakhir yang masih berlaku; lihat undoSerials
      for (let i = live.length - 1; i >= 0; i--) {
        if (live[i].refType === base && live[i].refNo === r.refNo) {
          live.splice(i, 1);
          break;
        }
      }
    }
  }
  return live;
}

async function historyOf(tx: Tx, serialIds: number[]): Promise<Map<number, HistoryRow[]>> {
  const rows = await tx.serialHistory.findMany({ where: { serialId: { in: serialIds } }, orderBy: { id: "asc" } });
  const map = new Map<number, HistoryRow[]>();
  for (const r of rows) map.set(r.serialId, [...(map.get(r.serialId) ?? []), r]);
  return map;
}

/** Retur jual: serial kembali ke gudang. Hanya serial yang keluar lewat penjualan asal dan belum dikembalikan. */
export async function serialsBack(
  tx: Tx,
  ref: SerialRef,
  lines: (SerialLine & { source: { refType: string; refNo: string } })[],
): Promise<void> {
  for (const l of await serialLines(tx, lines)) {
    const rows = await tx.itemSerial.findMany({ where: { itemId: l.itemId, serialNo: { in: l.list } } });
    const history = await historyOf(
      tx,
      rows.map((s) => s.id),
    );
    for (const n of l.list) {
      const s = rows.find((x) => x.serialNo === n);
      const last = s && liveHistory(history.get(s.id) ?? []).at(-1);
      if (!s || s.status !== "SOLD" || last?.refType !== l.source.refType || last.refNo !== l.source.refNo)
        throw new StockError(
          `Item ${l.code}: nomor seri ${n} tidak terjual lewat ${l.source.refNo} atau sudah kembali.`,
        );
    }
    const state: State = { status: "IN_STOCK", warehouseId: l.warehouseId };
    await tx.itemSerial.updateMany({ where: { id: { in: rows.map((s) => s.id) } }, data: state });
    await record(
      tx,
      ref,
      rows.map((s) => ({ serialId: s.id, state })),
    );
  }
}

/**
 * Batalkan gerakan serial sebuah dokumen: tiap serial kembali ke keadaan sebelum dokumen itu.
 * Ditolak bila sesudahnya serial itu sudah dipakai dokumen lain yang masih berlaku.
 */
export async function undoSerials(tx: Tx, ref: SerialRef): Promise<void> {
  const own = { refType: ref.refType, refNo: ref.refNo };
  const touched = await tx.serialHistory.findMany({
    where: own,
    select: { serialId: true, serial: { select: { serialNo: true, itemId: true, item: { select: { code: true } } } } },
    distinct: ["serialId"],
  });
  if (touched.length === 0) return;
  await lockSerials(
    tx,
    touched.map((t) => t.serial.itemId),
  );
  const history = await historyOf(
    tx,
    touched.map((t) => t.serialId),
  );
  const undone: { serialId: number; state: State }[] = [];
  for (const t of touched) {
    const live = liveHistory(history.get(t.serialId) ?? []);
    const last = live.at(-1);
    if (last?.refType !== ref.refType || last.refNo !== ref.refNo)
      throw new StockError(
        `Item ${t.serial.item.code}: nomor seri ${t.serial.serialNo} sudah dipakai ${last?.refNo ?? "transaksi lain"} setelah ${ref.refNo}. Batalkan transaksi itu lebih dulu.`,
      );
    const before = live.at(-2);
    undone.push({
      serialId: t.serialId,
      state: before
        ? { status: before.status, warehouseId: before.warehouseId }
        : { status: "CANCELLED", warehouseId: null },
    });
  }
  // dikelompokkan menurut keadaan tujuan supaya dokumen berisi ratusan serial tidak menjadi ratusan perintah
  const groups = new Map<string, { state: State; ids: number[] }>();
  for (const u of undone) {
    const key = `${u.state.status}:${u.state.warehouseId}`;
    groups.set(key, { state: u.state, ids: [...(groups.get(key)?.ids ?? []), u.serialId] });
  }
  for (const g of groups.values()) await tx.itemSerial.updateMany({ where: { id: { in: g.ids } }, data: g.state });
  await record(tx, { ...ref, refType: `${ref.refType}_VOID` }, undone);
}

export type SerialMismatch = { itemId: number; warehouseId: number; expected: string; actual: string };
/** Keadaan tiap serial harus sama dengan gerakan terakhir yang masih berlaku. Hasil kosong = konsisten. Dipakai uji. */
export async function verifySerialHistory(db: Tx, itemIds: number[]): Promise<string[]> {
  const rows = await db.itemSerial.findMany({
    where: { itemId: { in: itemIds } },
    include: { history: { orderBy: { id: "asc" } } },
  });
  return rows.flatMap((s) => {
    const last = liveHistory(s.history).at(-1) ?? { status: "CANCELLED", warehouseId: null };
    const newest = s.history.at(-1);
    const same = (x: { status: string; warehouseId: number | null } | undefined) =>
      x?.status === s.status && x.warehouseId === s.warehouseId;
    return same(last) && same(newest) ? [] : [s.serialNo];
  });
}

/** Jumlah serial di tiap gudang harus sama dengan stoknya. Hasil kosong = konsisten. */
export async function verifySerials(db: Pick<Tx, "$queryRaw">, itemIds?: number[]): Promise<SerialMismatch[]> {
  const filter = itemIds && itemIds.length > 0 ? Prisma.sql`AND i."id" IN (${Prisma.join(itemIds)})` : Prisma.empty;
  return db.$queryRaw<SerialMismatch[]>`
    WITH s AS (
      SELECT x."itemId", x."warehouseId", COUNT(*) AS n
      FROM "ItemSerial" x JOIN "Item" i ON i."id" = x."itemId"
      WHERE x."status" = 'IN_STOCK' ${filter} GROUP BY 1, 2
    ), b AS (
      SELECT x."itemId", x."warehouseId", x."qty"
      FROM "StockBalance" x JOIN "Item" i ON i."id" = x."itemId" WHERE i."useSerial" ${filter}
    )
    SELECT COALESCE(s."itemId", b."itemId") AS "itemId",
           COALESCE(s."warehouseId", b."warehouseId") AS "warehouseId",
           COALESCE(b."qty", 0)::text AS expected, COALESCE(s.n, 0)::text AS actual
    FROM s FULL JOIN b ON b."itemId" = s."itemId" AND b."warehouseId" = s."warehouseId"
    WHERE COALESCE(b."qty", 0) <> COALESCE(s.n, 0)`;
}
