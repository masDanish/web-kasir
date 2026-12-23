// Bagian bersama laporan yang susunannya mengikuti menu Laporan iPOS: kolom, saringan rentang, tipe barang, dan urutan.
import { Prisma } from "../../generated/prisma/client";
import { TYPE_LABEL } from "../catalog/item";
import { between, idList } from "./context";
import type { Raw, SqlColumn } from "./sql-report";
import type { Db, Filter, Kind, Option, ReportCtx } from "./types";

const sql = Prisma.sql;
type Sql = Prisma.Sql;

export const col = (field: string, header: string, kind?: Kind): SqlColumn => ({ field, header, kind });
export const sum = (field: string, header: string, kind: Kind = "money"): SqlColumn => ({
  field,
  header,
  kind,
  sum: true,
});
export const BRANCH: SqlColumn = { field: "branch", header: "Cabang", multi: true };

const SUGGEST = 500; // paling banyak pilihan di kotak saran; selebihnya diketik
const pairs = (rows: { code: string; name: string }[]): Option[] => rows.map((r) => ({ value: r.code, label: r.name }));
const byCode = { select: { code: true, name: true }, orderBy: { code: "asc" as const }, take: SUGGEST };
const range = (name: string, label: string, suggest?: (db: Db) => Promise<Option[]>): Filter => ({
  type: "range",
  name,
  label,
  suggest,
});
export const numberRange = range("no", "No Transaksi");
export const itemRange = range("item", "Item", async (db) => pairs(await db.item.findMany(byCode)));
export const supplierRange = range("supp", "Supplier", async (db) => pairs(await db.supplier.findMany(byCode)));
export const customerRange = range("pel", "Pelanggan", async (db) => pairs(await db.customer.findMany(byCode)));
const salesCodes = async (db: Db) => pairs(await db.salesperson.findMany(byCode));
export const salesRange = range("sales", "Sales", salesCodes);
/** Sales 1 sampai Sales 4 menurut urutannya di nota. */
export const salesRanges = [1, 2, 3, 4].map((n) => range(`sales${n}_`, `Sales ${n}`, salesCodes));
const names = async (rows: Promise<{ name: string }[]>) => (await rows).map((r) => ({ value: r.name, label: r.name }));
const byName = { select: { name: true }, orderBy: { name: "asc" as const }, take: SUGGEST };
export const categoryRange = range("jns", "Jenis", (db) => names(db.category.findMany(byName)));
export const brandRange = range("mrk", "Merek", (db) => names(db.brand.findMany(byName)));

/** Syarat Sales 1 sampai Sales 4 untuk dokumen d; field = "code" karena rentangnya memakai kode sales. */
export const salesWhere = (v: Record<string, string>) =>
  Prisma.join(
    [1, 2, 3, 4].map((n) =>
      v[`sales${n}_1`] || v[`sales${n}_2`]
        ? sql`AND EXISTS (SELECT 1 FROM "DocumentSales" ds JOIN "Salesperson" sp ON sp."id" = ds."salespersonId"
            WHERE ds."documentId" = d."id" AND ds."position" = ${n} ${between(v, `sales${n}_`, sql`sp."code"`)})`
        : Prisma.empty,
    ),
    " ",
  );

export const typeFilter = (types = ["GOODS", "SERVICE", "ASSEMBLY", "NON_INVENTORY"]): Filter => ({
  type: "multi",
  name: "tipe",
  label: "Tipe",
  all: "semua tipe",
  options: types.map((value) => ({ value, label: TYPE_LABEL[value] })),
});
/** Hanya nama tipe yang dikenal yang sampai ke sini, karena readReport membuang pilihan lain. */
export const typeWhere = (v: Record<string, string>) =>
  v.tipe ? sql`AND i."type"::text = ANY(${v.tipe.split(",")})` : Prisma.empty;
export const idsWhere = (column: Sql, v: string | undefined) =>
  v ? sql`AND ${column} = ANY(${idList(v)})` : Prisma.empty;

/** Urut Berdasar dan arahnya. `by` = nama pilihan, sebutannya, dan kolom hasil query. */
export function sorting(by: Record<string, [label: string, column: Sql]>, down = false) {
  const filters: Filter[] = [
    {
      type: "select",
      name: "urut",
      label: "Urut berdasar",
      options: Object.entries(by).map(([value, [label]]) => ({ value, label })),
    },
    {
      type: "select",
      name: "arah",
      label: "Urutan",
      options: [
        { value: "naik", label: "Naik" },
        { value: "turun", label: "Turun" },
      ].sort((a, b) => (down ? b.value.localeCompare(a.value) : a.value.localeCompare(b.value))),
    },
  ];
  const order = ({ values: v }: ReportCtx) => {
    const column = Object.hasOwn(by, v.urut) ? by[v.urut][1] : Object.values(by)[0][1];
    return sql`${column} ${(v.arah || (down ? "turun" : "naik")) === "turun" ? sql`DESC` : sql`ASC`} NULLS LAST`;
  };
  return { filters, order };
}

/** Satuan barang sebagai JSON [["DUS",12],["PCS",1]], terbesar dulu; dipakai `inUnits`. Barangnya i. */
export const UNITS = sql`(SELECT json_agg(json_build_array(n."name", iu."conversion") ORDER BY iu."conversion" DESC, iu."id")
  FROM "ItemUnit" iu JOIN "Unit" n ON n."id" = iu."unitId" WHERE iu."itemId" = i."id")`;
/** Nama satuan dasar barang i. */
export const BASE_UNIT = sql`(SELECT n."name" FROM "ItemUnit" iu JOIN "Unit" n ON n."id" = iu."unitId" WHERE iu."itemId" = i."id" AND iu."conversion" = 1 ORDER BY iu."id" LIMIT 1)`;

/** Jumlah dalam satuan dasar ditulis per satuan seperti kolom Konversi iPOS: 30 menjadi "2 DUS 6 PCS". */
export function inUnits(qty: Raw[string], units: Raw[string]): string {
  if (qty === null) return "";
  let rest = new Prisma.Decimal(String(qty));
  if (rest.isZero()) return "0";
  const minus = rest.isNegative();
  rest = rest.abs();
  const list = (JSON.parse(String(units ?? "[]")) as [string, number][]).map(
    ([name, size]) => [name, new Prisma.Decimal(size)] as const,
  );
  const out: string[] = [];
  list.forEach(([name, size], i) => {
    const n = i === list.length - 1 ? rest.div(size) : rest.div(size).floor();
    if (n.isZero()) return;
    rest = rest.sub(n.mul(size));
    out.push(`${n.toDecimalPlaces(4).toString().replace(".", ",")} ${name}`);
  });
  return `${minus ? "-" : ""}${out.join(" ")}`;
}
