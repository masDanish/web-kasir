// Saldo Awal Hutang / Piutang seperti iPOS: per supplier atau pelanggan, banyak faktur lama sekaligus, Hapus Detail,
// Hapus per Supplier / Pelanggan, dan Import Excel. Tiap faktur tetap satu dokumen (postOpeningDebt).
import { Prisma } from "../../generated/prisma/client";
import { FinanceError, isId, readNote, record, type FinanceCtx } from "./finance";
import {
  OPENING_DEBT,
  parseOpeningDebt,
  postOpeningDebt,
  voidOpeningDebt,
  type OpeningDebtInput,
} from "./opening-balance";
import type { Side } from "./settlement";
import { readKey } from "../purchase/purchase";
import { readCell } from "../import/values";
import type { Field } from "../import/fields";
import type { XCell, XSheet } from "../xlsx/read";

type Tx = Prisma.TransactionClient;
export const MAX_DEBT_ROWS = 500;
type Row = Omit<OpeningDebtInput, "clientKey" | "partyId">;

/** Formulir per pihak: kunci klien satu untuk semua baris, tiap baris diberi akhiran nomor urutnya. */
export function parseOpeningDebtBatch(raw: unknown, side: Side): { clientKey: string; partyId: number; rows: Row[] } {
  const r = record(raw);
  const clientKey = readKey(r.clientKey);
  if (!isId(r.partyId)) throw new FinanceError(`Pilih ${OPENING_DEBT[side].party.toLowerCase()}.`);
  if (!Array.isArray(r.rows) || r.rows.length === 0) throw new FinanceError("Isi minimal satu faktur lama.");
  if (r.rows.length > MAX_DEBT_ROWS) throw new FinanceError(`Maksimal ${MAX_DEBT_ROWS} faktur sekali simpan.`);
  const rows = r.rows.map((x: unknown, i) => {
    try {
      const { externalNo, date, dueDate, total, note } = parseOpeningDebt(
        { ...record(x), clientKey, partyId: r.partyId },
        side,
      );
      return { externalNo, date, dueDate, total, note };
    } catch (e) {
      if (e instanceof FinanceError) throw new FinanceError(`Baris ${i + 1}: ${e.message}`);
      throw e;
    }
  });
  const seen = new Set<string>();
  rows.forEach((row, i) => {
    const key = row.externalNo.toLowerCase();
    if (seen.has(key)) throw new FinanceError(`Baris ${i + 1}: No Transaksi ${row.externalNo} diisi dua kali.`);
    seen.add(key);
  });
  return { clientKey, partyId: r.partyId, rows };
}

/** Simpan semua baris; satu baris ditolak berarti tidak ada yang tersimpan (satu transaksi database). */
export async function postOpeningDebts(
  tx: Tx,
  ctx: FinanceCtx,
  side: Side,
  input: { clientKey: string; partyId: number; rows: Row[] },
): Promise<{ id: number; number: string }[]> {
  const out: { id: number; number: string }[] = [];
  for (const [i, row] of input.rows.entries()) {
    try {
      out.push(
        await postOpeningDebt(tx, ctx, side, {
          ...row,
          partyId: input.partyId,
          clientKey: `${input.clientKey}#${i + 1}`,
        }),
      );
    } catch (e) {
      if (e instanceof FinanceError && input.rows.length > 1)
        throw new FinanceError(`Baris ${i + 1} (${row.externalNo}): ${e.message}`);
      throw e;
    }
  }
  return out;
}

/** Hapus per Supplier / Pelanggan: batalkan semua faktur lama pihak itu di cabang ini, semuanya atau tidak sama sekali. */
export async function voidPartyOpeningDebts(
  tx: Tx,
  ctx: FinanceCtx,
  side: Side,
  partyId: number,
  reason: string,
): Promise<number> {
  const s = OPENING_DEBT[side];
  const docs = await tx.document.findMany({
    where: { branchId: ctx.branch.id, type: s.type, status: "POSTED", [s.partyKey]: partyId },
    select: { id: true, externalNo: true },
    orderBy: { id: "asc" },
  });
  if (docs.length === 0)
    throw new FinanceError(`Tidak ada saldo awal ${side} yang berlaku untuk ${s.party.toLowerCase()} ini.`);
  for (const d of docs) {
    try {
      await voidOpeningDebt(tx, ctx, side, d.id, reason);
    } catch (e) {
      if (e instanceof FinanceError) throw new FinanceError(`Faktur ${d.externalNo}: ${e.message}`);
      throw e;
    }
  }
  return docs.length;
}

// ---------- Import Excel ----------

export const DEBT_SHEET_COLUMNS = (side: Side) => [
  { key: "party", label: `Kode ${OPENING_DEBT[side].party}`, required: true },
  { key: "externalNo", label: "No Transaksi", required: true },
  { key: "date", label: "Tanggal", required: true },
  { key: "dueDate", label: "Tanggal JT", required: false },
  { key: "total", label: "Jumlah", required: true },
  { key: "note", label: "Keterangan", required: false },
];
export const DEBT_SHEET_SAMPLES = [
  ["SUP001", "INV-0091", "2026-11-28", "2026-12-28", "1500000", "faktur lama"],
  ["SUP001", "INV-0102", "2026-11-30", "", "250000", ""],
];
export type DebtSheetError = { row: number; column: string; message: string };
const MONEY: Field = { key: "total", label: "Jumlah", type: "money", samples: [] };

/** Tanggal dari sel: angka tanggal Excel, atau teks 2026-12-31 / 31/12/2026. */
export function sheetDate(cell: XCell | undefined): string | null | "salah" {
  const raw = cell?.value.trim() ?? "";
  if (!raw) return null;
  if (cell?.kind === "number") {
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 1 || n > 2958465) return "salah";
    return new Date(Date.UTC(1899, 11, 30) + n * 86_400_000).toISOString().slice(0, 10);
  }
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(raw);
  const local = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(raw);
  if (!iso && !local) return "salah";
  const [y, mo, d] = iso ? [iso[1], iso[2], iso[3]] : [local![3], local![2], local![1]];
  const text = `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`;
  const back = new Date(`${text}T00:00:00Z`);
  return Number.isNaN(back.getTime()) || back.toISOString().slice(0, 10) !== text ? "salah" : text;
}

/** Baca lembar Excel menjadi kelompok per pihak. Semua kesalahan dikumpulkan; ada satu saja berarti tidak disimpan. */
export async function readDebtSheet(
  db: Pick<Tx, "supplier" | "customer">,
  side: Side,
  sheet: XSheet,
): Promise<{ groups: Map<number, Row[]>; errors: DebtSheetError[]; count: number }> {
  const columns = DEBT_SHEET_COLUMNS(side);
  const [head, ...body] = sheet.rows;
  const errors: DebtSheetError[] = [];
  const titles = (head?.cells ?? []).map((c) => c.value.replace(/\*/g, "").trim().toLowerCase());
  const at = Object.fromEntries(columns.map((c) => [c.key, titles.indexOf(c.label.toLowerCase())]));
  for (const c of columns)
    if (c.required && at[c.key] < 0) errors.push({ row: head?.no ?? 1, column: c.label, message: "kolom tidak ada" });
  if (errors.length) return { groups: new Map(), errors, count: 0 };
  const rows = body.filter((r) => r.cells.some((c) => c.value.trim() !== ""));
  if (rows.length === 0)
    return { groups: new Map(), errors: [{ row: 2, column: "-", message: "belum ada baris" }], count: 0 };
  if (rows.length > MAX_DEBT_ROWS)
    return {
      groups: new Map(),
      errors: [{ row: 1, column: "-", message: `maksimal ${MAX_DEBT_ROWS} baris` }],
      count: 0,
    };
  const cell = (r: (typeof rows)[number], key: string) => (at[key] >= 0 ? r.cells[at[key]] : undefined);
  const codes = [...new Set(rows.map((r) => cell(r, "party")?.value.trim() ?? "").filter(Boolean))];
  const find = {
    where: { code: { in: codes, mode: "insensitive" as const } },
    select: { id: true, code: true, active: true },
  };
  const parties = side === "hutang" ? await db.supplier.findMany(find) : await db.customer.findMany(find);
  const byCode = new Map(parties.map((p) => [p.code.toLowerCase(), p]));
  const groups = new Map<number, Row[]>();
  const seen = new Set<string>();
  for (const r of rows) {
    const bad = (column: string, message: string) => errors.push({ row: r.no, column, message });
    const code = cell(r, "party")?.value.trim() ?? "";
    const party = byCode.get(code.toLowerCase());
    if (!code) bad(columns[0].label, "wajib diisi");
    else if (!party || !party.active) bad(columns[0].label, `${code} tidak ditemukan atau nonaktif`);
    const externalNo = readNote(cell(r, "externalNo")?.value ?? "", 60);
    if (!externalNo) bad("No Transaksi", "wajib diisi");
    const date = sheetDate(cell(r, "date"));
    if (date === null) bad("Tanggal", "wajib diisi");
    else if (date === "salah") bad("Tanggal", "bukan tanggal. Tulis 2026-12-31 atau 31/12/2026");
    const due = sheetDate(cell(r, "dueDate"));
    if (due === "salah") bad("Tanggal JT", "bukan tanggal. Tulis 2026-12-31 atau 31/12/2026");
    const total = readCell(MONEY, cell(r, "total"));
    if ("error" in total) bad("Jumlah", total.error);
    else if (!total.value || Number(total.value) <= 0) bad("Jumlah", "harus lebih dari 0");
    const key = `${party?.id}:${externalNo?.toLowerCase()}`;
    if (party && externalNo && seen.has(key)) bad("No Transaksi", "diisi dua kali untuk pihak yang sama");
    seen.add(key);
    if (!party || !externalNo || !date || date === "salah" || due === "salah" || "error" in total || !total.value)
      continue;
    const list = groups.get(party.id) ?? [];
    list.push({
      externalNo,
      date,
      dueDate: due,
      total: new Prisma.Decimal(total.value),
      note: readNote(cell(r, "note")?.value ?? ""),
    });
    groups.set(party.id, list);
  }
  return { groups, errors, count: rows.length };
}
