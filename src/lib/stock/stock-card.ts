import { Prisma } from "../../generated/prisma/client";
import { prisma } from "../core/prisma";

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;

export type CardRow = {
  id: number;
  date: Date;
  refType: string;
  refNo: string;
  warehouseCode: string;
  qtyIn: Dec; // satuan dasar
  qtyOut: Dec; // satuan dasar, positif
  cost: Dec; // per satuan dasar
  value: Dec; // bertanda: + masuk, - keluar
  balanceQty: Dec;
  balanceValue: Dec;
};

export type StockCard = {
  opening: { qty: Dec; value: Dec };
  rows: CardRow[];
  truncated: boolean;
  closing: { qty: Dec; value: Dec };
  /** Perbandingan seumur hidup (tanpa batas tanggal) untuk gudang yang dipilih. */
  stored: Dec; // jumlah StockBalance
  fromMovements: Dec; // jumlah StockMovement
  consistent: boolean;
};

/**
 * Kartu stok satu item: saldo awal periode, pergerakan, dan saldo berjalan (satuan dasar).
 * Hanya gudang milik cabang yang diminta. warehouseId null = semua gudang cabang itu.
 * from inklusif, toExclusive eksklusif (null = tanpa batas).
 */
export async function loadStockCard(p: {
  itemId: number;
  branchId: number;
  warehouseId: number | null;
  from: Date | null;
  toExclusive: Date | null;
  limit?: number;
}): Promise<StockCard> {
  const limit = Math.min(Math.max(p.limit ?? 1000, 1), 5000);
  const wh = { branchId: p.branchId, ...(p.warehouseId ? { id: p.warehouseId } : {}) };
  const base = { itemId: p.itemId, warehouse: wh };

  const before = p.from
    ? await prisma.stockMovement.aggregate({
        _sum: { qty: true, value: true },
        where: { ...base, date: { lt: p.from } },
      })
    : null;
  const opening = { qty: new D(before?._sum.qty ?? 0), value: new D(before?._sum.value ?? 0) };

  const range = {
    ...(p.from ? { gte: p.from } : {}),
    ...(p.toExclusive ? { lt: p.toExclusive } : {}),
  };
  const found = await prisma.stockMovement.findMany({
    where: { ...base, ...(p.from || p.toExclusive ? { date: range } : {}) },
    include: { warehouse: { select: { code: true } } },
    orderBy: [{ date: "asc" }, { id: "asc" }],
    take: limit + 1,
  });
  const truncated = found.length > limit;
  const shown = truncated ? found.slice(0, limit) : found;

  let qty = opening.qty;
  let value = opening.value;
  const rows: CardRow[] = shown.map((m) => {
    qty = qty.add(m.qty);
    value = value.add(m.value);
    return {
      id: m.id,
      date: m.date,
      refType: m.refType,
      refNo: m.refNo,
      warehouseCode: m.warehouse.code,
      qtyIn: m.qty.gt(0) ? m.qty : new D(0),
      qtyOut: m.qty.lt(0) ? m.qty.neg() : new D(0),
      cost: m.cost,
      value: m.value,
      balanceQty: qty,
      balanceValue: value,
    };
  });

  const [bal, mov] = await Promise.all([
    prisma.stockBalance.aggregate({ _sum: { qty: true }, where: { itemId: p.itemId, warehouse: wh } }),
    prisma.stockMovement.aggregate({ _sum: { qty: true }, where: base }),
  ]);
  const stored = new D(bal._sum.qty ?? 0);
  const fromMovements = new D(mov._sum.qty ?? 0);

  return {
    opening,
    rows,
    truncated,
    closing: { qty, value },
    stored,
    fromMovements,
    consistent: stored.eq(fromMovements),
  };
}

const BASE_LABEL: Record<string, string> = {
  OPENING: "Saldo awal",
  PURCHASE: "Pembelian",
  PURCHASE_RETURN: "Retur beli",
  SALE: "Penjualan",
  POS_SALE: "Penjualan kasir",
  SALES_RETURN: "Retur jual",
  ITEM_IN: "Item masuk",
  ITEM_OUT: "Item keluar",
  OPNAME: "Stok opname",
  TRANSFER: "Transfer gudang",
  POINT_REDEEM: "Tukar poin",
  TRANSFER_TERIMA: "Terima transfer antar cabang",
  PO_DP: "DP pesanan beli",
  PO_DP_RETURN: "Pengembalian DP pesanan beli",
  SO_DP: "DP pesanan jual",
  SO_DP_RETURN: "Pengembalian DP pesanan jual",
  BAYAR_HUTANG: "Pembayaran hutang",
  BAYAR_PIUTANG: "Pembayaran piutang",
  KAS_MASUK: "Kas masuk",
  KAS_KELUAR: "Kas keluar",
  KAS_TRANSFER: "Transfer kas",
  SALDO_AWAL: "Saldo awal perkiraan",
  SALDO_HUTANG: "Saldo awal hutang",
  SALDO_PIUTANG: "Saldo awal piutang",
  TUTUP_TAHUN: "Tutup tahun",
};

/** Nama jenis transaksi untuk tampilan; "_VOID" menjadi awalan "Batal". */
export function refLabel(refType: string): string {
  const isVoid = refType.endsWith("_VOID");
  const key = isVoid ? refType.slice(0, -5) : refType;
  const name = BASE_LABEL[key] ?? key;
  return isVoid ? `Batal ${name.toLowerCase()}` : name;
}

/** "2026-12-31" + n hari, tanpa zona waktu. null bila format salah. */
export function addDays(text: string, n: number): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!m) return null;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3]) + n * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}
