// Menu Laporan > Penjualan di iPOS selain laporan per nota dan per barang: wilayah, komisi, kartu, e-money, poin, dan grafik.
import { Prisma } from "../../generated/prisma/client";
import { customerLedger } from "../points/points";
import { between } from "./context";
import { docRow, EXTRA, NOTE_VOID, regionFilter, salespersonFilter, SELL, warehouseFilter } from "./documents";
import { EVENT_ORDER, moduleFilter, PAID, PAID_SUMS, saleRows, userFilter } from "./ipos-docs";
import { BRANCH, col, customerRange, numberRange, salesRanges, sum } from "./parts";
import { SALES_CHART_REPORTS } from "./sales-charts";
import { REGION_BY_GOODS } from "./sales-groups";
import { bankFilter, CARDS, commissionLines, nonCashLines } from "./sales-money";
import { sqlReport } from "./sql-report";
import type { Filter, Option, ReportCtx, ReportDef, ReportMenu } from "./types";

const sql = Prisma.sql;
type Sql = Prisma.Sql;

// ---------- WILAYAH ----------

/** Wilayah atau sub wilayah pelanggan dari kolom x."regionId". Wilayah menggabungkan semua subnya. */
export const area = (sub: boolean): { id: Sql; name: Sql; join: Sql } => ({
  id: sub ? sql`r."id"` : sql`COALESCE(r."parentId", r."id")`,
  name: sql`COALESCE(${sub ? sql`COALESCE(u."name" || ' / ', '') || a."name"` : sql`a."name"`}, 'Tanpa wilayah')`,
  join: sql`LEFT JOIN "Region" r ON r."id" = x."regionId" LEFT JOIN "Region" a ON a."id" = ${sub ? sql`r."id"` : sql`COALESCE(r."parentId", r."id")`}
    LEFT JOIN "Region" u ON u."id" = a."parentId"`,
});
const NOTE_REGION = "Wilayah menurut data pelanggan saat ini. Lainnya adalah QRIS, transfer, e-money, poin, dan DP.";

function byRegion(sub: boolean, detail: boolean): ReportDef {
  const a = area(sub);
  const label = sub ? "Sub Wilayah" : "Wilayah";
  const kind = `Per ${label} ${detail ? "Detail" : "Rekap"}`;
  const common = {
    slug: `jual-${sub ? "sub-" : ""}wilayah-${detail ? "detail" : "rekap"}`,
    kind,
    title: `Laporan Penjualan ${kind}`,
    description: detail
      ? `Penjualan tiap pelanggan di setiap ${label.toLowerCase()}.`
      : `Penjualan tiap ${label.toLowerCase()} pelanggan.`,
    time: "period" as const,
    clock: true,
    branch: true,
    note: `${NOTE_VOID} ${NOTE_REGION}`,
    filters: [customerRange, salesRanges[0], regionFilter, warehouseFilter, moduleFilter],
  };
  if (!detail)
    return sqlReport({
      ...common,
      unit: label.toLowerCase(),
      columns: [col("area", label), sum("total", "Total Transaksi"), ...PAID],
      order: sql`t."id" = '0', t."area", t."id"`,
      query: (ctx) => sql`
        SELECT COALESCE(${a.id}, 0)::text AS "id", ${a.name} AS "area", ${PAID_SUMS} FROM (${saleRows(ctx)}) x ${a.join} GROUP BY 1, 2`,
    });
  return sqlReport({
    ...common,
    unit: "pelanggan",
    columns: [col("partyCode", "Kode Pel."), col("party", "Nama Pelanggan"), sum("total", "Total Transaksi"), ...PAID],
    groups: [{ key: "areaId", head: (r) => `${label}: ${r.area}` }],
    extra: ["areaId", "area"],
    order: sql`t."areaId" = 0, t."area", t."areaId", t."party", t."id"`,
    query: (ctx) => sql`
      SELECT x."partyId"::text || ':' || COALESCE(${a.id}, 0) AS "id", COALESCE(${a.id}, 0) AS "areaId", ${a.name} AS "area", x."partyCode", x."party", ${PAID_SUMS}
      FROM (${saleRows(ctx)}) x ${a.join} GROUP BY x."partyId", x."partyCode", x."party", 2, 3`,
  });
}

// ---------- KOMISI ----------

const COMMISSION_FILTERS: Filter[] = [
  {
    type: "multi",
    name: "sales",
    label: "Sales",
    all: "semua sales",
    options: (salespersonFilter as { options: Option[] }).options,
  },
  {
    type: "select",
    name: "posisi",
    label: "Sebagai",
    all: "Sales 1 sampai 4",
    options: [1, 2, 3, 4].map((n) => ({ value: String(n), label: `Sales ${n}` })),
  },
];
const NOTE_COMMISSION = "Komisi dihitung saat transaksi. Retur dan pembatalan menguranginya di tanggal kejadiannya.";
const part = (kind: string) => sql`COALESCE(SUM(x."commission") FILTER (WHERE x."kind" = ${kind}), 0)`;
const commissionRecap = sqlReport({
  slug: "komisi-sales-rekap",
  kind: "Komisi Sales Rekap",
  title: "Laporan Komisi Sales Rekap",
  description: "Komisi tiap sales menurut tipe transaksinya.",
  time: "period",
  branch: true,
  unit: "sales",
  filters: COMMISSION_FILTERS,
  columns: [
    col("code", "Kode"),
    col("person", "Nama Sales"),
    sum("pos", "Kasir"),
    sum("sale", "Penjualan"),
    sum("back", "Retur Penjualan"),
    sum("commission", "Komisi"),
  ],
  note: NOTE_COMMISSION,
  order: sql`t."code", t."id"`,
  query: (ctx) => sql`
    SELECT x."salespersonId"::text AS "id", x."code", x."person", ${part("Kasir")} AS "pos", ${part("Faktur")} AS "sale", ${part("Retur")} AS "back", SUM(x."commission") AS "commission"
    FROM (${commissionLines(ctx)}) x GROUP BY x."salespersonId", x."code", x."person"`,
});
const commissionDetail = sqlReport({
  slug: "komisi-sales-detail",
  kind: "Komisi Sales Detail",
  title: "Laporan Komisi Sales Detail",
  description: "Komisi tiap sales di setiap transaksi.",
  time: "period",
  branch: true,
  unit: "komisi",
  filters: COMMISSION_FILTERS,
  columns: [
    col("kind", "Tipe Transaksi"),
    col("number", "No Transaksi"),
    col("day", "Tanggal", "date"),
    BRANCH,
    col("code", "Kode"),
    col("person", "Nama Sales"),
    sum("commission", "Komisi"),
  ],
  note: `${NOTE_VOID} ${NOTE_COMMISSION}`,
  extra: EXTRA,
  order: sql`${EVENT_ORDER}, t."position"`,
  row: docRow(SELL),
  query: commissionLines,
});

// ---------- KARTU DAN E-MONEY ----------

const productFilter: Filter = {
  type: "select",
  name: "produk",
  label: "Produk",
  all: "Semua produk",
  options: async (db) =>
    (await db.eMoneyProduct.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } })).map((p) => ({
      value: String(p.id),
      label: p.name,
    })),
};
const NOTE_CARD =
  "Menurut tanggal pembayarannya, termasuk DP dan pelunasan piutang. Pembatalan dan retur mengurangi jumlahnya. Biaya bank belum dicatat.";
function electronic(p: { emoney: boolean; detail: boolean }): ReportDef {
  const title = p.emoney ? "Laporan Penjualan E-Money" : "Laporan Penjualan Kartu Bayar";
  const name = p.emoney ? "Nama Produk" : "Nama Bank";
  const lines = (ctx: ReportCtx) => nonCashLines(ctx, p.emoney ? ["EMONEY"] : CARDS);
  const kind = p.detail ? "Detail" : "Rekap";
  const common = {
    slug: `${p.emoney ? "emoney" : "kartu"}-${kind.toLowerCase()}`,
    kind,
    title: `${title} ${kind}`,
    description: p.detail ? "Satu baris per pembayaran." : `Jumlah pembayaran tiap ${p.emoney ? "produk" : "bank"}.`,
    time: "period" as const,
    branch: true,
    filters: [p.emoney ? productFilter : bankFilter],
    note: NOTE_CARD,
  };
  if (!p.detail)
    return sqlReport({
      ...common,
      unit: p.emoney ? "produk" : "bank",
      columns: [
        ...(p.emoney ? [] : [col("method", "Kartu")]),
        col("bank", name),
        sum("docs", "Jml Trs", "qty"),
        sum("net", "Jumlah"),
      ],
      order: sql`t."method", t."bank", t."id"`,
      query: (ctx) => sql`
        SELECT x."method" || ':' || COALESCE(x."bank", '') AS "id", x."method", x."bank", SUM(x."sign") AS "docs", SUM(x."net") AS "net" FROM (${lines(ctx)}) x GROUP BY x."method", x."bank"`,
    });
  return sqlReport({
    ...common,
    unit: "pembayaran",
    columns: [
      col("kind", "Tipe Transaksi"),
      col("docs", "No Transaksi"),
      col("day", "Tanggal", "date"),
      BRANCH,
      ...(p.emoney ? [] : [col("method", "Kartu")]),
      col("bank", name),
      sum("net", "Jumlah"),
    ],
    extra: [...EXTRA, "settlementId"],
    order: sql`t."at", t."payId"`,
    row: (r, ctx) =>
      r.settlementId
        ? {
            tone: r.sign === "-1" ? "minus" : undefined,
            href:
              Number(r.branchId) === ctx.active.id && ctx.can("bayarpiutang.view")
                ? `/penjualan/pembayaran/${r.settlementId}`
                : undefined,
          }
        : docRow(SELL)(r, ctx),
    query: lines,
  });
}

// ---------- POIN ----------

/**
 * Poin tiap pelanggan. Poin yang hangus tidak dicatat sebagai gerakan, jadi saldo pelanggan yang poinnya punya masa berlaku
 * dihitung ulang oleh buku poin; pelanggan lain cukup dijumlahkan database. Saldo poin berlaku di semua cabang.
 */
function points(monthly: boolean): ReportDef {
  const base = sqlReport({
    slug: monthly ? "poin-per-bulan" : "poin-akumulasi",
    kind: monthly ? "Point Per Bulan" : "Akumulasi Point",
    title: monthly ? "Laporan Point Per Bulan" : "Laporan Akumulasi Point",
    description: monthly
      ? "Poin masuk, keluar, dan sisanya dalam satu bulan."
      : "Saldo awal, masuk, keluar, dan saldo akhir poin tiap pelanggan.",
    time: monthly ? "month" : "period",
    branch: false,
    unit: "pelanggan",
    filters: [customerRange],
    columns: [
      col("code", "Kode"),
      col("name", "Nama Pelanggan"),
      ...(monthly ? [] : [col("open", "Awal", "qty")]),
      sum("in", "Masuk", "qty"),
      sum("out", "Keluar", "qty"),
      col("gone", "Hangus", "qty"),
      col("end", "Akhir", "qty"),
    ],
    note: "Poin berlaku di semua cabang. Retur dan pembatalan masuk ke kolom Keluar atau Masuk menurut arahnya. Akhir = Awal + Masuk - Keluar - Hangus.",
    extra: ["open", "expiring"],
    order: sql`t."code", t."id"`,
    query: ({ values: v, branches: [b] }) => sql`
      SELECT m."customerId"::text AS "id", c."code", c."name", COALESCE(SUM(m."points") FILTER (WHERE m."date" < ${b.from}), 0) AS "open",
        COALESCE(SUM(m."points") FILTER (WHERE m."date" >= ${b.from} AND m."points" > 0), 0) AS "in",
        COALESCE(-SUM(m."points") FILTER (WHERE m."date" >= ${b.from} AND m."points" < 0), 0) AS "out", 0 AS "gone", SUM(m."points") AS "end",
        bool_or(m."expiresAt" IS NOT NULL) AS "expiring"
      FROM "PointMovement" m JOIN "Customer" c ON c."id" = m."customerId"
      WHERE m."date" < ${b.until} ${between(v, "pel", sql`c."code"`)} GROUP BY m."customerId", c."code", c."name"`,
    // level 0 hanya penanda untuk `rows` di bawah: saldonya harus dihitung buku poin
    row: (r) => ({ tone: undefined, ...(r.expiring === "true" && { level: 0 }) }),
  });
  const at = (field: string) => base.columns.findIndex((c) => c.header === field);
  return {
    ...base,
    rows: async (db, ctx, page) => {
      const [{ from, until }] = ctx.branches;
      const rows = await base.rows(db, ctx, page);
      const out = [];
      for (const r of rows) {
        if (r.level === undefined) {
          out.push(r);
          continue;
        }
        const [open, end] = [
          await customerLedger(db, Number(r.id), { before: from }),
          await customerLedger(db, Number(r.id), { before: until }),
        ];
        const cells = [...r.cells];
        if (at("Awal") >= 0) cells[at("Awal")] = String(open.balance);
        cells[at("Hangus")] = String(end.expired - open.expired);
        cells[at("Akhir")] = String(end.balance);
        out.push({ ...r, level: undefined, cells });
      }
      return out;
    },
  };
}

export const SALES_MORE_MENUS: ReportMenu[] = [
  {
    title: "Laporan Penjualan Per Wilayah Pelanggan",
    kinds: [
      byRegion(false, false),
      byRegion(false, true),
      byRegion(true, false),
      byRegion(true, true),
      REGION_BY_GOODS,
    ],
  },
  { title: "Laporan Komisi Sales", kinds: [commissionRecap, commissionDetail] },
  {
    title: "Laporan Penjualan Kartu Bayar",
    kinds: [electronic({ emoney: false, detail: false }), electronic({ emoney: false, detail: true })],
  },
  {
    title: "Laporan Penjualan E-Money",
    kinds: [electronic({ emoney: true, detail: false }), electronic({ emoney: true, detail: true })],
  },
  { title: "Laporan Point Pelanggan", kinds: [points(false), points(true)] },
  { title: "Laporan Grafik Penjualan", kinds: SALES_CHART_REPORTS },
  {
    title: "Csv Faktur Pajak Keluaran",
    href: "/penjualan/faktur-pajak",
    description: "Ekspor faktur pajak keluaran ke CSV dan XML Coretax.",
    permission: "fakturpajak.view",
  },
];

// ---------- LABA PENJUALAN (menu Akuntansi) ----------

const profitFilters = [
  numberRange,
  customerRange,
  salesRanges[0],
  regionFilter,
  warehouseFilter,
  userFilter(SELL.invoices),
  moduleFilter,
];
const NOTE_PROFIT = `${NOTE_VOID} Hanya penjualan; retur tidak dikurangkan. Total pokok adalah HPP saat barang dijual.`;
export const PROFIT_MENUS: ReportMenu[] = [
  {
    title: "Laporan Laba Kotor Jual Rekap",
    kinds: [
      sqlReport({
        slug: "laba-kotor-jual",
        title: "Laporan Laba Kotor Jual Rekap",
        description: "Laba tiap nota sesudah potongan dan biaya.",
        time: "period",
        clock: true,
        branch: true,
        filters: profitFilters,
        columns: [
          col("number", "No Transaksi"),
          col("time", "Tanggal", "date"),
          BRANCH,
          col("dept", "Dept."),
          col("partyCode", "Kode Pel."),
          col("party", "Nama Pelanggan"),
          sum("goods", "Sub Total"),
          sum("cost", "Total Pokok"),
          sum("gross", "Laba Kotor"),
          sum("other", "Biaya Msk Total (+)"),
          sum("cut", "Pot. Faktur"),
          sum("store", "Biaya Lain"),
          sum("profit", "Laba Jual"),
        ],
        note: `${NOTE_PROFIT} Sub total tanpa pajak. Laba Jual = Laba Kotor + Biaya Masuk Total - Potongan Faktur - Biaya Lain (biaya yang ditanggung toko).`,
        extra: EXTRA,
        order: EVENT_ORDER,
        row: docRow(SELL),
        query: (ctx) => sql`
          SELECT y.*, y."goods" - y."cost" AS "gross", y."goods" - y."cost" + y."other" - y."cut" - y."store" AS "profit" FROM (
            SELECT x.*, x."total" - x."tax" - x."other" - x."round" + x."cut" AS "goods",
              x."sign" * COALESCE((SELECT SUM(l."cost") FROM "DocumentLine" l WHERE l."documentId" = x."docId"), 0) AS "cost"
            FROM (${saleRows(ctx)}) x
          ) y`,
      }),
    ],
  },
  {
    title: "Analisa Laba Jual Detail",
    kinds: [
      sqlReport({
        slug: "analisa-laba-jual",
        title: "Analisa Laba Jual Detail",
        description: "Harga jual, harga pokok, dan laba tiap barang di setiap nota.",
        time: "period",
        clock: true,
        branch: true,
        unit: "barang",
        filters: [
          ...profitFilters.slice(0, 1),
          { type: "range", name: "item", label: "Item" },
          ...profitFilters.slice(1),
        ],
        columns: [
          col("code", "Kode Item"),
          col("item", "Nama Item"),
          sum("qty", "Jumlah", "qty"),
          col("unit", "Satuan"),
          col("price", "Harga Jual", "money"),
          sum("net", "Total Jual"),
          sum("cost", "Total Pokok"),
          sum("profit", "Laba"),
          {
            field: "margin",
            header: "% Laba",
            kind: "qty",
            total: sql`ROUND(SUM(t."profit") * 100 / NULLIF(SUM(t."net"), 0), 2)`,
          },
        ],
        groups: [
          {
            key: "docKey",
            row: true,
            head: (r) =>
              [r.number, r.time, `${r.partyCode} ${r.party}`, r.sign === "-1" && "BATAL"].filter(Boolean).join("  |  "),
          },
        ],
        note: `${NOTE_PROFIT} Total jual sudah dipotong semua diskon, tanpa pajak dan biaya lain.`,
        extra: [...EXTRA, "docKey", "number", "time", "partyCode", "party"],
        order: sql`${EVENT_ORDER}, t."lineNo", t."lineId"`,
        row: docRow(SELL),
        query: (ctx) => sql`
          SELECT l."id" || ':' || x."sign" AS "id", l."id" AS "lineId", l."lineNo", x."id" AS "docKey", x."docId", x."branchId", x."type", x."sign", x."at", x."number", x."time",
            x."partyCode", x."party", i."code", i."name" AS "item", x."sign" * l."qty" AS "qty", u."name" AS "unit", l."price", x."sign" * l."netTotal" AS "net",
            x."sign" * l."cost" AS "cost", x."sign" * (l."netTotal" - l."cost") AS "profit", ROUND((l."netTotal" - l."cost") * 100 / NULLIF(l."netTotal", 0), 2) AS "margin"
          FROM (${saleRows(ctx)}) x JOIN "DocumentLine" l ON l."documentId" = x."docId" JOIN "Item" i ON i."id" = l."itemId"
            JOIN "ItemUnit" iu ON iu."id" = l."itemUnitId" JOIN "Unit" u ON u."id" = iu."unitId"
          WHERE TRUE ${between(ctx.values, "item", sql`i."code"`)}`,
      }),
    ],
  },
];
