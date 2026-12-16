// Memeriksa seluruh isi berkas dan menyusun apa yang akan disimpan. Tidak menulis apa pun ke database.
// Pratinjau dan penyimpanan memakai rencana yang sama, jadi yang dilihat pengguna adalah yang disimpan.
import { Prisma } from "../../generated/prisma/client";
import { checkDiscount } from "../catalog/discount";
import { checkItemCode } from "../catalog/item";
import { checkCode } from "../core/party";
import type { XSheet } from "../xlsx/read";
import { checkMapping, FIELDS, type Kind, type Mapping, type Mode } from "./fields";
import { readCell } from "./values";

export class ImportError extends Error {}
type Db = Prisma.TransactionClient;

export type RowError = { row: number; column: string; value: string; message: string };
/** Satu baris berkas. Isian yang kolomnya tidak dipasangkan atau selnya kosong tidak ada di `v`. */
type Values = Partial<Record<string, string>>;
type Line = { row: number; v: Values };

export type UnitPlan = {
  unit: string;
  conversion: string;
  barcode?: string;
  prices: { level: number; price: string }[];
  /** id ItemUnit bila satuannya sudah ada pada item */
  id?: number;
};
export type ItemPlan = {
  id?: number;
  code: string;
  v: Values;
  type: "GOODS" | "SERVICE" | "NON_INVENTORY";
  supplierId?: number;
  priceMode?: "SINGLE" | "BY_UNIT" | "BY_LEVEL";
  costPrice: string;
  units: UnitPlan[];
};
export type PartyPlan = {
  id?: number;
  code: string;
  v: Values;
  groupId?: number;
  regionId?: number;
  salespersonId?: number;
};

export type Plan = {
  errors: RowError[];
  notes: string[];
  created: number;
  updated: number;
  skipped: number;
  /** nama master yang belum ada dan akan dibuat */
  units: string[];
  categories: string[];
  brands: string[];
  items: ItemPlan[];
  parties: PartyPlan[];
};
type ErrorFn = (row: number, field: string, value: string | undefined, message: string) => void;

const low = (s: string) => s.toLowerCase();
const TYPES: Partial<Record<string, ItemPlan["type"]>> = {
  barang: "GOODS",
  inventory: "GOODS",
  jasa: "SERVICE",
  "non inventory": "NON_INVENTORY",
  "non-inventory": "NON_INVENTORY",
};

export async function planImport(db: Db, kind: Kind, sheet: XSheet, mapping: Mapping, mode: Mode): Promise<Plan> {
  const [head, ...body] = sheet.rows;
  if (!head) throw new ImportError("Lembar pertama kosong.");
  const bad = checkMapping(kind, mapping, Math.max(...sheet.rows.map((r) => r.cells.length)));
  if (bad) throw new ImportError(bad);
  if (body.length === 0) throw new ImportError("Tidak ada baris data di bawah judul kolom.");

  const plan: Plan = {
    errors: [],
    notes: [],
    created: 0,
    updated: 0,
    skipped: 0,
    units: [],
    categories: [],
    brands: [],
    items: [],
    parties: [],
  };
  const fields = FIELDS[kind].filter((f) => f.key in mapping);
  const labels = new Map(FIELDS[kind].map((f) => [f.key, f.label]));
  const error: ErrorFn = (row, field, value, message) =>
    plan.errors.push({ row, column: labels.get(field)!, value: value ?? "", message });

  let rounded = 0;
  let phones = 0;
  const lines: Line[] = body.map(({ no, cells }) => {
    const v: Values = {};
    for (const f of fields) {
      const cell = cells[mapping[f.key]];
      const r = readCell(f, cell);
      if ("error" in r) {
        error(no, f.key, cell?.value, r.error);
        v[f.key] = undefined;
      } else if (r.value) {
        v[f.key] = r.value;
        if (r.rounded) rounded++;
        if (f.key === "phone" && cell?.kind === "number" && !r.value.startsWith("0")) phones++;
      }
    }
    return { row: no, v };
  });
  if (rounded) plan.notes.push(`${rounded} harga dibulatkan ke 2 angka desimal.`);
  if (phones)
    plan.notes.push(`${phones} nomor telepon tersimpan sebagai angka di Excel, angka 0 di depannya mungkin hilang.`);

  if (kind === "item") await planItems(db, lines, mode, plan, error);
  else await planParties(db, kind, lines, mode, plan, error);
  plan.errors.sort((a, b) => a.row - b.row);
  return plan;
}

/** Sel yang isinya salah sudah dilaporkan sendiri, jadi tidak dilaporkan lagi sebagai kosong. */
const blank = (l: Line, key: string) => !l.v[key] && !(key in l.v);

/** Cari id dari kode, tanpa membedakan huruf besar kecil. */
async function idsByCode(db: Db, table: "Item" | "Supplier" | "Customer", codes: string[]) {
  const rows = await db.$queryRaw<{ id: number; code: string }[]>(
    Prisma.sql`SELECT id, code FROM ${Prisma.raw(`"${table}"`)} WHERE lower(code) = ANY(${codes.map(low)})`,
  );
  return new Map(rows.map((r) => [low(r.code), r.id]));
}

/** Cari rujukan dari kode atau nama. Nama yang dimiliki lebih dari satu data tidak ditebak. */
function finder(rows: { id: number; name: string; code?: string; active: boolean }[], what: string) {
  const byName = new Map<string, typeof rows>();
  for (const r of rows) byName.set(low(r.name), [...(byName.get(low(r.name)) ?? []), r]);
  const byCode = new Map(rows.flatMap((r) => (r.code ? [[low(r.code), [r]] as const] : [])));
  return (text: string): { id: number } | { error: string } => {
    const found = byCode.get(low(text)) ?? byName.get(low(text)) ?? [];
    if (found.length === 0) return { error: `${what} belum ada. Tambahkan dulu atau kosongkan` };
    if (found.length > 1) return { error: `ada ${found.length} ${what.toLowerCase()} bernama sama` };
    return found[0].active ? { id: found[0].id } : { error: `${what} sudah nonaktif` };
  };
}

async function planParties(
  db: Db,
  kind: "supplier" | "pelanggan",
  lines: Line[],
  mode: Mode,
  plan: Plan,
  error: ErrorFn,
) {
  const codes = lines.flatMap((l) => l.v.code ?? []);
  const ids = await idsByCode(db, kind === "supplier" ? "Supplier" : "Customer", codes);
  const refs =
    kind === "supplier"
      ? []
      : ([
          ["groupId", "group", finder(await db.customerGroup.findMany(), "Grup pelanggan")],
          ["regionId", "region", finder(await db.region.findMany(), "Wilayah")],
          ["salespersonId", "salesperson", finder(await db.salesperson.findMany(), "Sales")],
        ] as const);
  const seen = new Map<string, number>();
  for (const line of lines) {
    const { row, v } = line;
    const code = v.code ?? "";
    const badCode = code || blank(line, "code") ? checkCode(code) : null;
    if (badCode) error(row, "code", code, badCode);
    const twin = seen.get(low(code));
    if (code && twin) error(row, "code", code, `kode sama dengan baris ${twin}`);
    else if (code) seen.set(low(code), row);
    const id = ids.get(low(code));
    if (!id && blank(line, "name")) error(row, "name", "", "wajib diisi");
    if (v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email))
      error(row, "email", v.email, "format email tidak valid");
    if (v.nik && !/^\d{16}$/.test(v.nik)) error(row, "nik", v.nik, "harus 16 digit angka");
    if (id && mode === "lewati") {
      plan.skipped++;
      continue;
    }
    const p: PartyPlan = { code, v, ...(id && { id }) };
    for (const [key, field, find] of refs) {
      const text = v[field];
      if (!text) continue;
      const r = find(text);
      if ("error" in r) error(row, field, text, r.error);
      else p[key] = r.id;
    }
    plan.parties.push(p);
    plan[id ? "updated" : "created"]++;
  }
}

async function planItems(db: Db, lines: Line[], mode: Mode, plan: Plan, error: ErrorFn) {
  const codes = lines.flatMap((l) => l.v.code ?? []);
  const barcodes = lines.flatMap((l) => l.v.barcode ?? []);
  const ids = await idsByCode(db, "Item", [...codes, ...barcodes]);
  const taken = await db.itemUnit.findMany({
    where: { barcode: { in: [...barcodes, ...codes] } },
    select: { id: true, barcode: true, item: { select: { code: true } } },
  });
  const old = await db.item.findMany({
    where: { id: { in: codes.flatMap((c) => ids.get(low(c)) ?? []) } },
    select: {
      id: true,
      type: true,
      priceMode: true,
      costPrice: true,
      units: {
        select: {
          id: true,
          conversion: true,
          unit: { select: { name: true } },
          _count: { select: { prices: true } },
        },
      },
    },
  });
  const existing = new Map(old.map((i) => [i.id, i]));
  const findSupplier = finder(
    await db.supplier.findMany({ select: { id: true, code: true, name: true, active: true } }),
    "Supplier",
  );
  const barcodeOwner = new Map(taken.map((t) => [t.barcode!, t]));
  const codeRows = new Map(lines.flatMap((l) => (l.v.code ? [[low(l.v.code), l.row] as const] : [])));

  /** Nama master yang dipakai. Yang belum ada dicatat untuk dibuat, yang nonaktif ditolak. */
  const master = (rows: { name: string; active: boolean }[], fresh: string[], field: string) => {
    const known = new Map(rows.map((r) => [low(r.name), r.active]));
    return (row: number, name: string) => {
      const active = known.get(low(name));
      if (active === false) error(row, field, name, "sudah nonaktif. Aktifkan dulu atau pakai yang lain");
      if (active !== undefined) return;
      known.set(low(name), true);
      fresh.push(name);
    };
  };
  const needUnit = master(await db.unit.findMany(), plan.units, "unit");
  const needCategory = master(await db.category.findMany(), plan.categories, "category");
  const needBrand = master(await db.brand.findMany(), plan.brands, "brand");

  const groups = new Map<string, Line[]>();
  for (const l of lines) {
    const code = l.v.code ?? "";
    const badCode = code || blank(l, "code") ? checkItemCode(code) : null;
    if (badCode) error(l.row, "code", code, badCode);
    if (code) groups.set(low(code), [...(groups.get(low(code)) ?? []), l]);
  }

  const seenBarcode = new Map<string, number>();
  for (const [key, group] of groups) {
    const item = existing.get(ids.get(key) ?? 0);
    const isBase = (l: Line) => new Prisma.Decimal(l.v.conversion ?? "1").eq(1);
    const base = group.find(isBase);
    const code = (base ?? group[0]).v.code!;
    for (const l of group) {
      if (base && l !== base && isBase(l)) error(l.row, "code", l.v.code, `kode sama dengan baris ${base.row}`);
      else if (base?.v.name && l.v.name && l.v.name !== base.v.name)
        error(l.row, "name", l.v.name, `berbeda dengan nama di baris ${base.row} yang kodenya sama`);
    }
    if (item && mode === "lewati") {
      plan.skipped++;
      continue;
    }
    if (!base && !item) {
      error(group[0].row, "conversion", group[0].v.conversion, "satuan dasar (isi 1) untuk kode ini tidak ada");
      continue;
    }
    const v = base?.v ?? {}; // keterangan item hanya diambil dari baris satuan dasar
    const row = (base ?? group[0]).row;
    if (!item && base && blank(base, "name")) error(row, "name", "", "wajib diisi");
    if (v.discount) {
      v.discount = v.discount.replace(/\s/g, "").replace(/,/g, ".");
      const badDiscount = checkDiscount(v.discount);
      if (badDiscount) error(row, "discount", v.discount, badDiscount);
    }

    // "Rakitan" hanya datang dari berkas ekspor: boleh untuk rakitan yang sudah ada, tidak membuat yang baru
    if (item?.type === "ASSEMBLY" && low(v.type ?? "") === "rakitan") delete v.type;
    const type = v.type ? TYPES[low(v.type)] : "GOODS";
    if (!type) error(row, "type", v.type, "pilihannya Barang, Jasa, atau Non Inventory");
    else if (item && v.type && item.type !== type)
      error(row, "type", v.type, "berbeda dengan item yang sudah ada. Tipe tidak diubah lewat import");
    if ((item?.type ?? type) !== "GOODS" && Number(v.minStock ?? 0) > 0)
      error(row, "minStock", v.minStock, "hanya untuk tipe Barang");
    if (v.category) needCategory(row, v.category);
    if (v.brand) needBrand(row, v.brand);
    const supplier = v.supplier ? findSupplier(v.supplier) : null;
    if (supplier && "error" in supplier) error(row, "supplier", v.supplier, supplier.error);

    const p: ItemPlan = {
      code,
      v,
      type: type ?? "GOODS",
      costPrice: v.costPrice ?? item?.costPrice.toFixed() ?? "0",
      units: [],
      ...(item && { id: item.id }),
      ...(supplier && "id" in supplier && { supplierId: supplier.id }),
    };
    const seenUnit = new Map<string, number>();
    for (const l of group) {
      const { unit, barcode } = l.v;
      const conversion = l.v.conversion ?? "1";
      if (!unit) {
        if (blank(l, "unit")) error(l.row, "unit", "", "wajib diisi");
        continue;
      }
      if (Number(conversion) === 0) error(l.row, "conversion", conversion, "harus lebih dari 0");
      const twin = seenUnit.get(low(unit));
      if (twin) error(l.row, "unit", unit, `satuan sama dengan baris ${twin} untuk kode yang sama`);
      seenUnit.set(low(unit), l.row);
      needUnit(l.row, unit);

      const known = item?.units.find((u) => low(u.unit.name) === low(unit));
      if (known && !known.conversion.eq(conversion))
        error(
          l.row,
          "conversion",
          conversion,
          `berbeda dengan isi yang sudah tercatat (${known.conversion.toFixed()})`,
        );
      if (item && !known && l === base)
        error(l.row, "unit", unit, "berbeda dengan satuan dasar item yang sudah ada. Satuan dasar tidak bisa diganti");

      if (barcode) {
        if (!/^[\x21-\x7E]{1,40}$/.test(barcode)) error(l.row, "barcode", barcode, "harus tanpa spasi");
        const twinRow = seenBarcode.get(barcode);
        if (twinRow) error(l.row, "barcode", barcode, `sama dengan baris ${twinRow}`);
        seenBarcode.set(barcode, l.row);
        const owner = barcodeOwner.get(barcode);
        if (owner && owner.id !== known?.id) error(l.row, "barcode", barcode, `sudah dipakai item ${owner.item.code}`);
        const otherRow = low(barcode) === key ? undefined : codeRows.get(low(barcode));
        const otherId = ids.get(low(barcode));
        if (otherRow) error(l.row, "barcode", barcode, `sama dengan kode item di baris ${otherRow}`);
        else if (otherId && otherId !== item?.id) error(l.row, "barcode", barcode, "sama dengan kode item lain");
      }
      p.units.push({
        unit,
        conversion,
        prices: ["price", "price2", "price3", "price4"].flatMap((k, i) => {
          const price = l.v[k];
          return price === undefined ? [] : [{ level: i + 1, price }];
        }),
        ...(barcode && { barcode }),
        ...(known && { id: known.id }),
      });
    }
    const codeOwner = item ? undefined : barcodeOwner.get(code);
    if (codeOwner) error(row, "code", code, `sudah dipakai sebagai barcode item ${codeOwner.item.code}`);

    // cara harga mengikuti isi berkas: ada level 2 ke atas, ada harga di satuan lain, atau satu harga saja
    const levels = p.units.some((u) => u.prices.some((x) => x.level > 1));
    const others = p.units.some((u) => u.prices.length > 0 && Number(u.conversion) !== 1);
    const priced = p.units.some((u) => u.prices.length > 0);
    if (!item || item.units.every((u) => u._count.prices === 0)) {
      if (priced || !item) p.priceMode = levels ? "BY_LEVEL" : others ? "BY_UNIT" : "SINGLE";
    } else if (levels && item.priceMode !== "BY_LEVEL")
      error(row, "price2", "", "item ini tidak memakai harga per level. Ganti dulu di halaman Harga item");
    else if (others && item.priceMode !== "BY_LEVEL" && item.priceMode !== "BY_UNIT")
      error(row, "price", "", "item ini tidak memakai harga per satuan. Ganti dulu di halaman Harga item");

    plan.items.push(p);
    plan[item ? "updated" : "created"]++;
  }
}
