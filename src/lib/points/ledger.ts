// Saldo poin yang bisa dipakai, dengan masa berlaku. Murni tanpa database. Poin yang lebih dulu habis masa berlakunya dipakai lebih dulu.
// Poin yang hangus tidak dicatat sebagai gerakan; saldo selalu dihitung ulang dari gerakannya. Tanpa masa berlaku, saldo = jumlah gerakan.

export type PointRow = {
  id: number;
  date: Date;
  points: number;
  expiresAt: Date | null; // hanya gerakan masuk; null = tidak pernah hangus
  reversesId: number | null;
  documentId: number | null;
  /** penjualan asal bila gerakan ini milik retur */
  sourceDocumentId: number | null;
};
type Lot = { left: number; expired: number; until: number; documentId: number | null };
type Spent = { from: { lot: Lot; points: number }[]; debt: number };

export type Ledger = {
  balance: number;
  expired: number;
  /** saldo sesaat setelah tiap gerakan */
  after: Map<number, number>;
  /** kelompok poin berikutnya yang akan hangus */
  next: { points: number; at: Date } | null;
};

/** rows harus urut id. Poin berlaku sampai sebelum expiresAt. */
export function pointLedger(rows: PointRow[], now: Date): Ledger {
  const lots: Lot[] = [];
  const lotOf = new Map<number, Lot>();
  const spentOf = new Map<number, Spent>();
  const after = new Map<number, number>();
  let debt = 0; // poin yang sudah terpakai lalu penjualannya dibatalkan
  let expired = 0;
  let clock = -Infinity;

  const settle = (at: number) => {
    clock = Math.max(clock, at); // dokumen bertanggal mundur tidak memutar waktu kembali
    for (const l of lots)
      if (l.left > 0 && l.until <= clock) {
        expired += l.left;
        l.expired += l.left;
        l.left = 0;
      }
  };
  const payDebt = (points: number) => {
    const paid = Math.min(debt, points);
    debt -= paid;
    return points - paid;
  };
  const add = (id: number, points: number, until: number, documentId: number | null) => {
    const lot = { left: payDebt(points), expired: 0, until, documentId };
    lots.push(lot);
    lotOf.set(id, lot);
  };
  const take = (points: number): Spent => {
    const from: Spent["from"] = [];
    let need = points;
    for (const lot of [...lots].sort((a, b) => a.until - b.until)) {
      const n = Math.min(lot.left, need);
      if (n === 0) continue;
      lot.left -= n;
      need -= n;
      from.push({ lot, points: n });
    }
    debt += need;
    return { from, debt: need };
  };
  /** Cabut poin yang didapat dari satu penjualan: dari kelompoknya sendiri dulu; yang sudah hangus tidak ditagih lagi. */
  const revoke = (lot: Lot, points: number): Spent => {
    const own = Math.min(lot.left, points);
    lot.left -= own;
    const gone = Math.min(lot.expired, points - own);
    const rest = take(points - own - gone);
    return { from: [{ lot, points: own }, ...rest.from], debt: rest.debt };
  };

  for (const r of rows) {
    settle(r.date.getTime());
    const spent = r.reversesId === null ? undefined : spentOf.get(r.reversesId);
    const lot = r.reversesId === null ? undefined : lotOf.get(r.reversesId);
    if (spent) {
      // pemakaian dibatalkan: kembali ke kelompok asal dengan masa berlaku semula
      for (const f of spent.from) f.lot.left += payDebt(f.points);
      if (spent.debt > 0) add(r.id, spent.debt, Infinity, r.documentId);
      settle(clock);
    } else if (lot) revoke(lot, -r.points);
    else if (r.points > 0) add(r.id, r.points, r.expiresAt?.getTime() ?? Infinity, r.documentId);
    else {
      const source =
        r.sourceDocumentId === null ? undefined : lots.find((l) => l.documentId === r.sourceDocumentId && l.until);
      spentOf.set(r.id, source ? revoke(source, -r.points) : take(-r.points));
    }
    after.set(r.id, lots.reduce((s, l) => s + l.left, 0) - debt);
  }
  settle(now.getTime());
  const live = lots.filter((l) => l.left > 0);
  const at = Math.min(...live.map((l) => l.until));
  return {
    balance: live.reduce((s, l) => s + l.left, 0) - debt,
    expired,
    after,
    next: Number.isFinite(at)
      ? { points: live.filter((l) => l.until === at).reduce((s, l) => s + l.left, 0), at: new Date(at) }
      : null,
  };
}
