// Isian barang dari Excel untuk lembar opname dan saldo awal item: satu baris satu barang, dicocokkan lewat kode atau barcode.
import { Prisma } from "../../generated/prisma/client";
import { advisoryLock } from "../core/lock";
import type { Field } from "../import/fields";
import { readCell } from "../import/values";
import type { XSheet } from "../xlsx/read";
import { readSerials } from "./serial";
import { StockError } from "./stock";
import { checkStockItem, type StockCtx } from "./stock-doc";
import { countOpnameRows, type CountRow } from "./stock-opname";

const D = Prisma.Decimal;
type Tx = Prisma.TransactionClient;

export const SHEET_KINDS = { opname: "opname.create", saldoawal: "saldoawal.update" } as const; // jenis dan haknya
export type SheetKind = keyof typeof SHEET_KINDS;
export const MAX_SHEET_ROWS = 2000;

const CODE: Field = {
  key: "code",
  label: "Kode",
  type: "text",
  max: 40,
  required: true,
  aliases: ["kode item", "kode barang", "kodeitem", "barcode"],
  samples: ["BRG001", "BRG002"],
};
const NAME: Field = {
  key: "name",
  label: "Nama",
  type: "text",
  aliases: ["nama item", "nama barang"],
  samples: ["Teh Melati 350 ml", "Gula Pasir"],
};
const UNIT: Field = { key: "unit", label: "Satuan", type: "text", max: 60, samples: ["pcs", "kg"] };
const QTY: Field = {
  key: "qty",
  label: "Jumlah",
  type: "qty",
  required: true,
  aliases: ["jumlah fisik", "stok", "stok fisik", "qty"],
  samples: ["24", "12.5"],
};
const COST: Field = {
  key: "cost",
  label: "Harga pokok",
  type: "money",
  aliases: ["harga beli", "hpp", "hargapokok"],
  samples: ["3200", "15500"],
};
const SERIALS: Field = {
  key: "serials",
  label: "Nomor seri",
  type: "text",
  aliases: ["serial", "no seri"],
  samples: ["", ""],
};
export const SHEET_FIELDS: Record<SheetKind, Field[]> = {
  opname: [CODE, NAME, UNIT, QTY],
  saldoawal: [CODE, NAME, UNIT, QTY, COST, SERIALS],
};

export type SheetError = { row: number; column: string; message: string };
export type SheetRow = CountRow & { itemId: number; conversion: Prisma.Decimal; cost: string; serials: string[] };

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[*:]/g, "")
    .replace(/\(.*?\)/g, "")
    .replace(/[\s_]+/g, " ")
    .trim();

/** Baca dan periksa berkas. Baris yang jumlahnya kosong dilewati, jadi lembar opname boleh baru terisi sebagian. */
export async function readStockSheet(
  db: Tx,
  kind: SheetKind,
  sheet: XSheet,
): Promise<{ rows: SheetRow[]; errors: SheetError[] }> {
  const [head, ...body] = sheet.rows;
  if (!head) throw new StockError("Lembar pertama kosong.");
  const names = head.cells.map((c) => norm(c.value));
  const at = new Map<string, number>();
  for (const f of SHEET_FIELDS[kind]) {
    const own = names.indexOf(norm(f.label));
    const i = own >= 0 ? own : names.findIndex((n) => f.aliases?.includes(n));
    if (i >= 0) at.set(f.key, i);
    else if (f.required) throw new StockError(`Kolom ${f.label} tidak ditemukan di baris pertama.`);
  }
  if (body.length > MAX_SHEET_ROWS) throw new StockError(`Maksimal ${MAX_SHEET_ROWS} baris per berkas.`);

  const errors: SheetError[] = [];
  const filled = body.flatMap(({ no, cells }) => {
    const v: Record<string, string> = {};
    let bad = false;
    for (const f of SHEET_FIELDS[kind]) {
      const i = at.get(f.key);
      if (i === undefined || f.key === "name") continue; // nama hanya untuk dibaca orang
      const r = readCell(f, cells[i]);
      if ("error" in r) {
        errors.push({ row: no, column: f.label, message: r.error });
        bad = true;
      } else v[f.key] = r.value;
    }
    if (bad || !v.qty) return [];
    if (v.code) return [{ no, v }];
    errors.push({ row: no, column: CODE.label, message: "wajib diisi" });
    return [];
  });

  const codes = [...new Set(filled.map((l) => l.v.code))];
  const include = { item: true, unit: true } as const;
  const barcodes = new Map(
    (await db.itemUnit.findMany({ where: { barcode: { in: codes } }, include })).map((u) => [u.barcode!, u]),
  );
  const units = await db.itemUnit.findMany({ where: { item: { code: { in: codes, mode: "insensitive" } } }, include });
  const byItem = new Map<string, typeof units>();
  for (const u of units) {
    const key = u.item.code.toLowerCase();
    byItem.set(key, [...(byItem.get(key) ?? []), u]);
  }

  /** Satu baris menjadi isian yang sah, atau pasangan kolom dan pesannya. */
  const seen = new Map<number, number>();
  const check = (no: number, v: Record<string, string>): SheetRow | [string, string] => {
    const own = byItem.get(v.code.toLowerCase());
    const same = (u: (typeof units)[number]) => u.unit.name.toLowerCase() === v.unit?.toLowerCase();
    const scanned = barcodes.get(v.code);
    const unit = scanned ?? own?.find((u) => (v.unit ? same(u) : u.conversion.eq(1)));
    if (!unit) {
      if (!own) return ["Kode", `item "${v.code}" tidak ditemukan`];
      return ["Satuan", v.unit ? `item ini tidak punya satuan "${v.unit}"` : "item ini belum punya satuan dasar"];
    }
    if (scanned && v.unit && !same(scanned)) return ["Satuan", `barcode ini milik satuan "${scanned.unit.name}"`];
    const { item } = unit;
    try {
      checkStockItem(item);
    } catch (e) {
      return ["Kode", (e as Error).message];
    }
    if (seen.has(item.id)) return ["Kode", `item ${item.code} sudah ada di baris ${seen.get(item.id)}`];
    seen.set(item.id, no);
    const base = new D(v.qty).mul(unit.conversion);
    if (new D(v.qty).gte("1e9") || !base.eq(base.toDecimalPlaces(4)))
      return ["Jumlah", "terlalu besar, atau lebih dari 4 desimal dalam satuan dasar"];
    let serials: string[] = [];
    if (kind === "opname") {
      if (item.useSerial) return ["Kode", `item ${item.code} memakai nomor seri, hitung lewat layar`];
    } else {
      if (base.isZero()) return ["Jumlah", "harus lebih dari 0"];
      try {
        serials = readSerials((v.serials ?? "").split(/[\s,;]+/).filter(Boolean), `Item ${item.code}`);
      } catch (e) {
        return ["Nomor seri", (e as Error).message];
      }
      if (!item.useSerial && serials.length > 0) return ["Nomor seri", `item ${item.code} tidak memakai nomor seri`];
      if (item.useSerial && !base.eq(serials.length))
        return ["Nomor seri", `perlu ${base} nomor seri, baru diisi ${serials.length}`];
    }
    return {
      itemId: item.id,
      itemUnitId: unit.id,
      conversion: unit.conversion,
      qty: v.qty,
      cost: v.cost || unit.cost.toFixed(2),
      serials,
    };
  };
  const rows: SheetRow[] = [];
  for (const { no, v } of filled) {
    const r = check(no, v);
    if (Array.isArray(r)) errors.push({ row: no, column: r[0], message: r[1] });
    else rows.push(r);
  }
  if (rows.length === 0 && errors.length === 0) throw new StockError("Tidak ada baris yang jumlahnya terisi.");
  errors.sort((a, b) => a.row - b.row);
  return { rows, errors };
}

/** Simpan isi berkas ke draf saldo awal. Barang yang sudah ada di dokumen ditolak, sama seperti menambah baris di layar. */
async function addOpeningRows(tx: Tx, branchId: number, id: number, rows: SheetRow[]): Promise<number> {
  await advisoryLock(tx, `stockdoc:${id}`);
  const doc = await tx.stockDocument.findFirst({
    where: { id, type: "OPENING", branchId },
    include: { lines: { select: { itemId: true, item: { select: { code: true } } } } },
  });
  if (!doc) throw new StockError("Dokumen tidak ditemukan.");
  if (doc.status !== "DRAFT") throw new StockError("Hanya dokumen draf yang bisa diubah.");
  const twin = doc.lines.find((l) => rows.some((r) => r.itemId === l.itemId));
  if (twin) throw new StockError(`Item ${twin.item.code} sudah ada di dokumen ini. Hapus barisnya dulu.`);
  await tx.stockDocumentLine.createMany({
    data: rows.map(({ serials, ...r }) => ({ ...r, stockDocumentId: id, serialNos: serials })),
  });
  return rows.length;
}

export const saveStockSheet = (
  tx: Tx,
  ctx: StockCtx,
  kind: SheetKind,
  id: number,
  rows: SheetRow[],
): Promise<number> =>
  kind === "opname" ? countOpnameRows(tx, ctx, id, rows) : addOpeningRows(tx, ctx.branch.id, id, rows);
