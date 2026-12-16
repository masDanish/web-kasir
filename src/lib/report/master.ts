// Laporan master data: barang, supplier, pelanggan, dan sales. Data master berlaku untuk semua cabang.
import { commissionText } from "../sales/commission";
import { Prisma } from "../../generated/prisma/client";
import { baseUnitOf, TYPE_LABEL } from "../catalog/item";
import { likeText } from "./context";
import { sqlReport } from "./sql-report";
import type { Db, Filter, Option, ReportDef } from "./types";

const like = (v: string) => ({ contains: v, mode: "insensitive" as const });
const byName = [{ name: "asc" as const }, { id: "asc" as const }];
const activeText = (a: boolean) => (a ? "Aktif" : "Nonaktif");

const STATUS: Filter = {
  type: "select",
  name: "status",
  label: "Status",
  all: "Semua status",
  options: [
    { value: "aktif", label: "Aktif" },
    { value: "nonaktif", label: "Nonaktif" },
  ],
};
const statusWhere = (v: string) => (v ? { active: v === "aktif" } : {});
const search = (placeholder: string): Filter => ({ type: "text", name: "q", label: "Cari", placeholder });
const named = (rows: { id: number; name: string }[]): Option[] =>
  rows.map((r) => ({ value: String(r.id), label: r.name }));
const idOf = (v: string) => (v ? Number(v) : undefined);
const select = { id: true, name: true } as const;
const orderBy = { name: "asc" } as const;

export const categoryFilter: Filter = {
  type: "select",
  name: "jenis",
  label: "Jenis",
  all: "Semua jenis",
  options: async (db) => named(await db.category.findMany({ select, orderBy })),
};
export const brandFilter: Filter = {
  type: "select",
  name: "merek",
  label: "Merek",
  all: "Semua merek",
  options: async (db) => named(await db.brand.findMany({ select, orderBy })),
};

const itemWhere = (v: Record<string, string>): Prisma.ItemWhereInput => ({
  ...(v.q && { OR: [{ code: like(v.q) }, { name: like(v.q) }, { units: { some: { barcode: like(v.q) } } }] }),
  ...(v.supplier && { supplier: { OR: [{ code: like(v.supplier) }, { name: like(v.supplier) }] } }),
  ...statusWhere(v.status),
  categoryId: idOf(v.jenis),
  brandId: idOf(v.merek),
});

const items: ReportDef = {
  slug: "barang",
  title: "Laporan Barang",
  description: "Daftar barang beserta satuan, harga, dan supplier utamanya.",
  time: "none",
  branch: false,
  unit: "barang",
  filters: [
    search("Kode, nama, atau barcode"),
    { type: "text", name: "supplier", label: "Supplier utama", placeholder: "Kode atau nama supplier" },
    categoryFilter,
    brandFilter,
    STATUS,
  ],
  columns: [
    { header: "Kode" },
    { header: "Nama" },
    { header: "Tipe" },
    { header: "Jenis" },
    { header: "Merek" },
    { header: "Supplier utama" },
    { header: "Rak" },
    { header: "Barcode" },
    { header: "Satuan dasar" },
    { header: "Satuan lain" },
    { header: "Stok minimum", kind: "qty" },
    { header: "Harga pokok (Rp)", kind: "money" },
    { header: "Harga jual (Rp)", kind: "money" },
    { header: "Status" },
  ],
  note: "Harga jual adalah harga level 1 untuk satuan dasar. Harga pokok adalah harga pokok master, bukan nilai stok.",
  summary: async (db, ctx) => ({ n: await db.item.count({ where: itemWhere(ctx.values) }) }),
  rows: async (db, ctx, page) => {
    const rows = await db.item.findMany({
      where: itemWhere(ctx.values),
      include: {
        category: true,
        brand: true,
        supplier: true,
        units: { include: { unit: true, prices: { orderBy: [{ level: "asc" }, { minQty: "asc" }] } } },
      },
      orderBy: byName,
      ...page,
    });
    return rows.map((r) => {
      const base = baseUnitOf(r.units);
      return {
        id: String(r.id),
        href: ctx.can("item.update") ? `/item/${r.id}/ubah` : undefined,
        cells: [
          r.code,
          r.name,
          TYPE_LABEL[r.type] ?? r.type,
          r.category?.name ?? null,
          r.brand?.name ?? null,
          r.supplier?.name ?? null,
          r.rack,
          base?.barcode ?? null,
          base?.unit.name ?? null,
          r.units
            .filter((u) => u.id !== base?.id)
            .map((u) => `${u.unit.name} (${u.conversion.toString().replace(".", ",")})`)
            .join(", "),
          r.minStock.toString(),
          r.costPrice.toFixed(2),
          base?.prices.find((p) => p.level === 1)?.price.toFixed(2) ?? null,
          activeText(r.active),
        ],
      };
    });
  },
};

const partyWhere = (v: Record<string, string>) => ({
  ...(v.q && { OR: [{ code: like(v.q) }, { name: like(v.q) }, { phone: like(v.q) }, { city: like(v.q) }] }),
  ...statusWhere(v.status),
});
const bankText = (r: { bankName: string | null; bankAccountNo: string | null; bankAccountName: string | null }) =>
  [r.bankName, r.bankAccountNo, r.bankAccountName && `a.n. ${r.bankAccountName}`].filter(Boolean).join(" ");
const partySearch = search("Kode, nama, telepon, atau kota");

const suppliers: ReportDef = {
  slug: "supplier",
  title: "Laporan Supplier",
  description: "Daftar supplier beserta kontak, termin, dan rekeningnya.",
  time: "none",
  branch: false,
  unit: "supplier",
  filters: [partySearch, STATUS],
  columns: [
    { header: "Kode" },
    { header: "Nama" },
    { header: "Kontak" },
    { header: "Telepon" },
    { header: "Email" },
    { header: "Alamat" },
    { header: "Kota" },
    { header: "Termin (hari)", kind: "qty" },
    { header: "NPWP" },
    { header: "Rekening" },
    { header: "Status" },
  ],
  summary: async (db, ctx) => ({ n: await db.supplier.count({ where: partyWhere(ctx.values) }) }),
  rows: async (db, ctx, page) =>
    (await db.supplier.findMany({ where: partyWhere(ctx.values), orderBy: byName, ...page })).map((r) => ({
      id: String(r.id),
      href: ctx.can("supplier.update") ? `/supplier/${r.id}/edit` : undefined,
      cells: [
        r.code,
        r.name,
        r.contactPerson,
        r.phone,
        r.email,
        r.address,
        r.city,
        String(r.creditDays),
        r.taxNumber,
        bankText(r),
        activeText(r.active),
      ],
    })),
};

/** Wilayah terpilih beserta semua sub wilayahnya. */
async function regionIds(db: Db, root: string): Promise<number[] | undefined> {
  if (!root) return undefined;
  const all = await db.region.findMany({ select: { id: true, parentId: true } });
  const out = new Set([Number(root)]);
  // jumlah putaran dibatasi ukuran himpunan, jadi data yang melingkar tidak membuatnya berputar terus
  for (let size = 0; size !== out.size;) {
    size = out.size;
    for (const r of all) if (r.parentId !== null && out.has(r.parentId)) out.add(r.id);
  }
  return [...out];
}
const customerWhere = async (db: Db, v: Record<string, string>): Promise<Prisma.CustomerWhereInput> => ({
  ...partyWhere(v),
  groupId: idOf(v.grup),
  regionId: { in: await regionIds(db, v.wilayah) },
  salespersonId: idOf(v.sales),
});

const customers: ReportDef = {
  slug: "pelanggan",
  title: "Laporan Pelanggan",
  description: "Daftar pelanggan beserta grup, wilayah, sales, dan limit kreditnya.",
  time: "none",
  branch: false,
  unit: "pelanggan",
  filters: [
    partySearch,
    {
      type: "select",
      name: "grup",
      label: "Grup",
      all: "Semua grup",
      options: async (db) => named(await db.customerGroup.findMany({ select, orderBy })),
    },
    {
      type: "select",
      name: "wilayah",
      label: "Wilayah",
      all: "Semua wilayah",
      options: async (db) => named(await db.region.findMany({ select, orderBy })),
    },
    {
      type: "select",
      name: "sales",
      label: "Sales",
      all: "Semua sales",
      options: async (db) => named(await db.salesperson.findMany({ select, orderBy })),
    },
    STATUS,
  ],
  columns: [
    { header: "Kode" },
    { header: "Nama" },
    { header: "Grup" },
    { header: "Wilayah" },
    { header: "Sales" },
    { header: "Telepon" },
    { header: "Email" },
    { header: "Alamat" },
    { header: "Kota" },
    { header: "Limit kredit (Rp)", kind: "money" },
    { header: "Termin (hari)", kind: "qty" },
    { header: "NPWP" },
    { header: "Status" },
  ],
  note: "Wilayah yang dipilih sudah termasuk semua sub wilayahnya. Limit kredit 0 berarti tidak boleh kredit.",
  summary: async (db, ctx) => ({ n: await db.customer.count({ where: await customerWhere(db, ctx.values) }) }),
  rows: async (db, ctx, page) =>
    (
      await db.customer.findMany({
        where: await customerWhere(db, ctx.values),
        include: { group: true, region: true, salesperson: true },
        orderBy: byName,
        ...page,
      })
    ).map((r) => ({
      id: String(r.id),
      href: ctx.can("pelanggan.update") ? `/pelanggan/${r.id}/edit` : undefined,
      cells: [
        r.code,
        r.name,
        r.group?.name ?? null,
        r.region?.name ?? null,
        r.salesperson?.name ?? null,
        r.phone,
        r.email,
        r.address,
        r.city,
        r.creditLimit.toFixed(2),
        String(r.creditDays),
        r.taxNumber,
        activeText(r.active),
      ],
    })),
};

const salespeople: ReportDef = {
  slug: "sales",
  title: "Laporan Sales",
  description: "Daftar sales beserta kontak, komisi, dan jumlah pelanggannya.",
  time: "none",
  branch: false,
  unit: "sales",
  filters: [partySearch, STATUS],
  columns: [
    { header: "Kode" },
    { header: "Nama" },
    { header: "Telepon" },
    { header: "Email" },
    { header: "Alamat" },
    { header: "Kota" },
    { header: "Komisi" },
    { header: "Pelanggan", kind: "qty" },
    { header: "Rekening" },
    { header: "Status" },
  ],
  summary: async (db, ctx) => ({ n: await db.salesperson.count({ where: partyWhere(ctx.values) }) }),
  rows: async (db, ctx, page) =>
    (
      await db.salesperson.findMany({
        where: partyWhere(ctx.values),
        include: { _count: { select: { customers: true } } },
        orderBy: byName,
        ...page,
      })
    ).map((r) => ({
      id: String(r.id),
      href: ctx.can("sales.update") ? `/sales/${r.id}/edit` : undefined,
      cells: [
        r.code,
        r.name,
        r.phone,
        r.email,
        r.address,
        r.city,
        commissionText(r),
        String(r._count.customers),
        bankText(r),
        activeText(r.active),
      ],
    })),
};

const priceKindFilter: Filter = {
  type: "select",
  name: "harga",
  label: "Harga",
  all: "Semua harga",
  options: [
    { value: "level", label: "Hanya level harga 2 ke atas" },
    { value: "jumlah", label: "Hanya harga menurut jumlah" },
    { value: "satuan", label: "Hanya satuan selain satuan dasar" },
  ],
};
const PRICE_WHERE: Record<string, Prisma.Sql> = {
  level: Prisma.sql`AND p."level" > 1`,
  jumlah: Prisma.sql`AND p."minQty" > 1`,
  satuan: Prisma.sql`AND iu."conversion" <> 1`,
};
const prices = sqlReport({
  slug: "harga",
  title: "Laporan Barang Multi Harga",
  description: "Semua harga jual tiap barang: menurut satuan, level harga, dan batas jumlah.",
  time: "none",
  branch: false,
  unit: "harga",
  filters: [search("Kode, nama, atau barcode"), categoryFilter, brandFilter, priceKindFilter, STATUS],
  columns: [
    { field: "code", header: "Kode" },
    { field: "name", header: "Nama" },
    { field: "category", header: "Jenis" },
    { field: "unit", header: "Satuan" },
    { field: "conversion", header: "Isi", kind: "qty" },
    { field: "level", header: "Level", kind: "qty" },
    { field: "minQty", header: "Mulai jumlah", kind: "qty" },
    { field: "cost", header: "Harga pokok (Rp)", kind: "money" },
    { field: "price", header: "Harga jual (Rp)", kind: "money" },
    { field: "markup", header: "Markup (%)", kind: "qty" },
  ],
  note: "Harga pokok adalah harga pokok master dikali isi satuannya. Markup dihitung dari harga pokok itu.",
  extra: ["itemId"],
  order: Prisma.sql`t."name", t."itemId", t."conversion", t."level", t."minQty", t."id"`,
  row: (r, ctx) => ({ href: ctx.can("item.update") ? `/item/${r.itemId}/ubah` : undefined }),
  query: ({ values: v }) => {
    const q = likeText(v.q);
    const n = (column: Prisma.Sql, value: string) =>
      value ? Prisma.sql`AND ${column} = ${Number(value)}` : Prisma.empty;
    return Prisma.sql`
      SELECT p."id", i."id" AS "itemId", i."code", i."name", c."name" AS "category", u."name" AS "unit", iu."conversion", p."level", p."minQty", p."price",
        ROUND(i."costPrice" * iu."conversion", 2) AS "cost", ROUND((p."price" / NULLIF(i."costPrice" * iu."conversion", 0) - 1) * 100, 2) AS "markup"
      FROM "ItemPrice" p JOIN "ItemUnit" iu ON iu."id" = p."itemUnitId" JOIN "Unit" u ON u."id" = iu."unitId" JOIN "Item" i ON i."id" = iu."itemId" LEFT JOIN "Category" c ON c."id" = i."categoryId"
      WHERE (i."code" ILIKE ${q} OR i."name" ILIKE ${q} OR iu."barcode" ILIKE ${q}) ${n(Prisma.sql`i."categoryId"`, v.jenis)} ${n(Prisma.sql`i."brandId"`, v.merek)}
        ${v.status ? Prisma.sql`AND i."active" = ${v.status === "aktif"}` : Prisma.empty} ${PRICE_WHERE[v.harga] ?? Prisma.empty}`;
  },
});

export const MASTER_REPORTS = [items, prices, suppliers, customers, salespeople];
