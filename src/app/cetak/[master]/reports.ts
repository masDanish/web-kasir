import { ACCOUNT_TYPE_LABEL } from "@/lib/accounting/account-types";
import { baseUnitOf, TYPE_LABEL } from "@/lib/catalog/item";
import { prisma } from "@/lib/core/prisma";
import { WEEKDAY_LABEL } from "@/lib/catalog/promo";

export const LIMIT = 5000;
const like = (v: string) => ({ contains: v, mode: "insensitive" as const });
const status = (a: boolean) => (a ? "Aktif" : "Nonaktif");
const s = (v: string | null | undefined) => v ?? "-";
const acc = (a: { code: string; name: string } | null) => (a ? `${a.code} ${a.name}` : "-");
const num = (v: { toString(): string }) => String(Number(v.toString()));
const dmy = (d: Date) => d.toISOString().slice(0, 10).split("-").reverse().join("/");
const byName = [{ name: "asc" as const }, { id: "asc" as const }];
const simpleWhere = (q: string) => (q ? { OR: [{ name: like(q) }, { description: like(q) }] } : {});

export type ReportDef = {
  title: string;
  permission: string;
  header: string[];
  load: (q: string, branchId: number) => Promise<string[][]>;
};

export const REPORTS: Record<string, ReportDef> = {
  supplier: {
    title: "Daftar Supplier",
    permission: "supplier",
    header: ["Kode", "Nama", "Telepon", "Kota", "Termin (hari)", "NPWP", "Status"],
    load: async (q) => {
      const where = q
        ? {
            OR: [
              { code: like(q) },
              { name: like(q) },
              { phone: like(q) },
              { city: like(q) },
              { contactPerson: like(q) },
            ],
          }
        : {};
      const rows = await prisma.supplier.findMany({ where, orderBy: byName, take: LIMIT + 1 });
      return rows.map((r) => [
        r.code,
        r.name,
        s(r.phone),
        s(r.city),
        String(r.creditDays),
        s(r.taxNumber),
        status(r.active),
      ]);
    },
  },
  pelanggan: {
    title: "Daftar Pelanggan",
    permission: "pelanggan",
    header: ["Kode", "Nama", "Grup", "Telepon", "Kota", "Batas kredit", "Termin (hari)", "Status"],
    load: async (q) => {
      const where = q ? { OR: [{ code: like(q) }, { name: like(q) }, { phone: like(q) }, { city: like(q) }] } : {};
      const rows = await prisma.customer.findMany({
        where,
        include: { group: true },
        orderBy: byName,
        take: LIMIT + 1,
      });
      return rows.map((r) => [
        r.code,
        r.name,
        s(r.group?.name),
        s(r.phone),
        s(r.city),
        r.creditLimit.toFixed(2),
        String(r.creditDays),
        status(r.active),
      ]);
    },
  },
  sales: {
    title: "Daftar Sales",
    permission: "sales",
    header: ["Kode", "Nama", "Telepon", "Komisi (%)", "Komisi per barang (Rp)", "Status"],
    load: async (q) => {
      const where = q ? { OR: [{ code: like(q) }, { name: like(q) }, { phone: like(q) }, { city: like(q) }] } : {};
      const rows = await prisma.salesperson.findMany({ where, orderBy: byName, take: LIMIT + 1 });
      return rows.map((r) => [
        r.code,
        r.name,
        s(r.phone),
        r.commissionRate.toFixed(2),
        r.commissionAmount.toFixed(2),
        status(r.active),
      ]);
    },
  },
  grup: {
    title: "Daftar Grup Pelanggan",
    permission: "grup",
    header: ["Nama", "Level harga", "Diskon", "Status"],
    load: async (q) => {
      const where = q ? { name: like(q) } : {};
      const rows = await prisma.customerGroup.findMany({ where, orderBy: byName, take: LIMIT + 1 });
      return rows.map((r) => [r.name, String(r.priceLevel), s(r.discount), status(r.active)]);
    },
  },
  wilayah: {
    title: "Daftar Wilayah",
    permission: "wilayah",
    header: ["Nama", "Induk", "Status"],
    load: async (q) => {
      const where = q ? { OR: [{ name: like(q) }, { parent: { name: like(q) } }] } : {};
      const rows = await prisma.region.findMany({ where, include: { parent: true }, orderBy: byName, take: LIMIT + 1 });
      return rows.map((r) => [r.name, s(r.parent?.name), status(r.active)]);
    },
  },
  gudang: {
    title: "Daftar Gudang",
    permission: "gudang",
    header: ["Kode", "Nama", "Alamat", "Telepon", "Status"],
    load: async (q, branchId) => {
      const where = {
        branchId, // batas cabang
        isTransit: false,
        ...(q ? { OR: [{ code: like(q) }, { name: like(q) }, { address: like(q) }] } : {}),
      };
      const rows = await prisma.warehouse.findMany({ where, orderBy: byName, take: LIMIT + 1 });
      return rows.map((r) => [r.code, r.name, s(r.address), s(r.phone), status(r.active)]);
    },
  },
  satuan: {
    title: "Daftar Satuan",
    permission: "satuan",
    header: ["Nama", "Keterangan", "Status"],
    load: async (q) => {
      const rows = await prisma.unit.findMany({ where: simpleWhere(q), orderBy: byName, take: LIMIT + 1 });
      return rows.map((r) => [r.name, s(r.description), status(r.active)]);
    },
  },
  jenis: {
    title: "Daftar Jenis",
    permission: "jenis",
    header: ["Nama", "Keterangan", "Status"],
    load: async (q) => {
      const rows = await prisma.category.findMany({ where: simpleWhere(q), orderBy: byName, take: LIMIT + 1 });
      return rows.map((r) => [r.name, s(r.description), status(r.active)]);
    },
  },
  merek: {
    title: "Daftar Merek",
    permission: "merek",
    header: ["Nama", "Keterangan", "Status"],
    load: async (q) => {
      const rows = await prisma.brand.findMany({ where: simpleWhere(q), orderBy: byName, take: LIMIT + 1 });
      return rows.map((r) => [r.name, s(r.description), status(r.active)]);
    },
  },
  bank: {
    title: "Daftar Bank",
    permission: "bank",
    header: ["Nama", "Akun kartu debit", "Akun kartu kredit", "Status"],
    load: async (q) => {
      const where = q ? { name: like(q) } : {};
      const rows = await prisma.bank.findMany({
        where,
        include: { debitAccount: true, creditAccount: true },
        orderBy: byName,
        take: LIMIT + 1,
      });
      return rows.map((r) => [r.name, acc(r.debitAccount), acc(r.creditAccount), status(r.active)]);
    },
  },
  emoney: {
    title: "Daftar E-Money",
    permission: "emoney",
    header: ["Nama", "Akun", "Status"],
    load: async (q) => {
      const where = q ? { name: like(q) } : {};
      const rows = await prisma.eMoneyProduct.findMany({
        where,
        include: { account: true },
        orderBy: byName,
        take: LIMIT + 1,
      });
      return rows.map((r) => [r.name, acc(r.account), status(r.active)]);
    },
  },
  item: {
    title: "Daftar Item",
    permission: "item",
    header: [
      "Kode",
      "Nama",
      "Jenis item",
      "Kelompok",
      "Merek",
      "Satuan dasar",
      "Satuan lain (konversi)",
      "Harga jual dasar",
      "Harga pokok",
      "Diskon",
      "Status",
    ],
    load: async (q) => {
      const where = q ? { OR: [{ code: like(q) }, { name: like(q) }, { units: { some: { barcode: like(q) } } }] } : {};
      const rows = await prisma.item.findMany({
        where,
        include: {
          category: true,
          brand: true,
          units: {
            include: { unit: true, prices: { orderBy: [{ level: "asc" as const }, { minQty: "asc" as const }] } },
          },
        },
        orderBy: byName,
        take: LIMIT + 1,
      });
      return rows.map((r) => {
        const base = baseUnitOf(r.units);
        const others = r.units.filter((u) => u.id !== base?.id).map((u) => `${u.unit.name}=${num(u.conversion)}`);
        const price = base?.prices.find((p) => p.level === 1);
        return [
          r.code,
          r.name,
          TYPE_LABEL[r.type] ?? r.type,
          s(r.category?.name),
          s(r.brand?.name),
          s(base?.unit.name),
          others.length ? others.join(", ") : "-",
          price ? price.price.toFixed(2) : "-",
          r.costPrice.toFixed(2),
          s(r.discount),
          status(r.active),
        ];
      });
    },
  },
  promo: {
    title: "Daftar Promo",
    permission: "promo",
    header: ["Nama", "Periode", "Jam", "Hari", "Prioritas", "Jumlah item", "Status"],
    load: async (q) => {
      const where = q ? { name: like(q) } : {};
      const rows = await prisma.promo.findMany({
        where,
        include: { _count: { select: { items: true } } },
        orderBy: [{ endDate: "desc" as const }, { id: "desc" as const }],
        take: LIMIT + 1,
      });
      return rows.map((r) => [
        r.name,
        `${dmy(r.startDate)} - ${dmy(r.endDate)}`,
        r.startTime && r.endTime ? `${r.startTime} - ${r.endTime}` : "Sepanjang hari",
        r.weekdays.length ? r.weekdays.map((w) => WEEKDAY_LABEL[w]).join(", ") : "Setiap hari",
        String(r.priority),
        String(r._count.items),
        status(r.active),
      ]);
    },
  },
  "daftar-akun": {
    title: "Daftar Akun Perkiraan",
    permission: "akun",
    header: ["Kode", "Nama", "Tipe", "Induk", "Jenis", "Kas/Bank", "Status"],
    load: async (q) => {
      const where = q ? { OR: [{ code: like(q) }, { name: like(q) }] } : {};
      const rows = await prisma.account.findMany({
        where,
        include: { parent: true },
        orderBy: [{ code: "asc" }, { id: "asc" }],
        take: LIMIT + 1,
      });
      return rows.map((r) => [
        r.code,
        r.name,
        ACCOUNT_TYPE_LABEL[r.type],
        acc(r.parent),
        r.isGroup ? "Induk" : "Detail",
        r.isCashBank ? "Ya" : "-",
        status(r.active),
      ]);
    },
  },
};
