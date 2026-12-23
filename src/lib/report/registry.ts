// Semua laporan, dikelompokkan menurut hak aksesnya. Laporan baru cukup ditambah di kelompoknya.
import { BOOK_REPORTS } from "./books";
import { DEBT_REPORTS } from "./debt";
import { PURCHASE_REPORTS, SALES_REPORTS } from "./documents";
import { BOOK_MENUS } from "./ipos-books";
import { DEBT_MENUS } from "./ipos-debt";
import { PURCHASE_MENUS, SALES_DOC_MENUS } from "./ipos-docs";
import { MASTER_MENUS } from "./ipos-master";
import { SALES_MORE_MENUS } from "./ipos-sales";
import { STOCK_MENUS } from "./ipos-stock";
import { LEDGER_REPORTS } from "./ledger";
import { MASTER_REPORTS } from "./master";
import { purchaseDaily, purchasePerItem } from "./purchase-items";
import { SALES_CHART_REPORTS } from "./sales-charts";
import { SALES_GROUP_REPORTS } from "./sales-groups";
import { SALES_MONEY_REPORTS } from "./sales-money";
import { shiftReport } from "./sales-shifts";
import { SALES_SUMMARY_REPORTS } from "./sales-summary";
import { STATEMENT_REPORTS } from "./statements";
import { STOCK_DOC_REPORTS } from "./stock-docs";
import { SERIAL_REPORTS } from "./stock-serials";
import type { ReportDef, ReportGroup } from "./types";

/** Laporan menu iPOS dan laporan tambahan digabung; laporan yang dipakai di keduanya hanya dimuat sekali. */
const group = (g: Omit<ReportGroup, "reports">, extra: ReportDef[]): ReportGroup => ({
  ...g,
  reports: [...new Set([...g.menus.flatMap((m) => ("kinds" in m ? m.kinds : [])), ...extra])],
});

export const REPORT_GROUPS: ReportGroup[] = [
  group(
    {
      slug: "master",
      title: "Laporan Master Data",
      description: "Barang, supplier, pelanggan, dan sales.",
      permission: "lapmaster.view",
      menus: MASTER_MENUS,
    },
    MASTER_REPORTS,
  ),
  group(
    {
      slug: "pembelian",
      title: "Laporan Pembelian",
      description: "Pesanan, faktur, dan retur pembelian, serta rekap per item.",
      permission: "lappembelian.view",
      menus: PURCHASE_MENUS,
    },
    [...PURCHASE_REPORTS, purchaseDaily, purchasePerItem],
  ),
  group(
    {
      slug: "penjualan",
      title: "Laporan Penjualan",
      description:
        "Pesanan, nota kasir, faktur, dan retur penjualan, rekap per item, supplier, dan wilayah, laba kotor, grafik, poin, komisi sales, pembayaran kartu, serta kasir per shift.",
      permission: "lappenjualan.view",
      menus: [...SALES_DOC_MENUS, ...SALES_MORE_MENUS],
    },
    [
      ...SALES_REPORTS,
      ...SALES_SUMMARY_REPORTS,
      ...SALES_GROUP_REPORTS,
      ...SALES_CHART_REPORTS,
      ...SALES_MONEY_REPORTS,
      shiftReport,
    ],
  ),
  group(
    {
      slug: "hutang-piutang",
      title: "Laporan Hutang Piutang",
      description: "Hutang dan piutang beredar, umur, mutasi, buku bantu, dan pembayarannya.",
      permission: "laphutangpiutang.view",
      menus: DEBT_MENUS,
    },
    DEBT_REPORTS,
  ),
  group(
    {
      slug: "persediaan",
      title: "Laporan Persediaan",
      description: "Item masuk, item keluar, opname, transfer gudang, mutasi stok, dan nomor seri.",
      permission: "lappersediaan.view",
      menus: STOCK_MENUS,
    },
    [...STOCK_DOC_REPORTS, ...SERIAL_REPORTS],
  ),
  group(
    {
      slug: "akuntansi",
      title: "Laporan Akuntansi",
      description:
        "Daftar perkiraan, kas masuk, kas keluar, transfer kas, jurnal, buku besar, neraca saldo, neraca lajur, laba rugi, dan neraca.",
      permission: "lapakuntansi.view",
      menus: BOOK_MENUS,
    },
    [...BOOK_REPORTS, ...LEDGER_REPORTS, ...STATEMENT_REPORTS],
  ),
];

export const findGroup = (slug: string) => REPORT_GROUPS.find((g) => g.slug === slug);
export function findReport(group: string, report: string) {
  const g = findGroup(group);
  const def = g?.reports.find((r) => r.slug === report);
  return g && def ? { group: g, def } : null;
}

/** Semua Jenis Laporan di menu yang memuat laporan ini. */
export const kindsOf = (g: ReportGroup, def: ReportDef): ReportDef[] =>
  g.menus.flatMap((m) => ("kinds" in m && m.kinds.includes(def) ? m.kinds : []));
/** Laporan yang tidak ada di menu iPOS. */
export const extraReports = (g: ReportGroup) => g.reports.filter((d) => kindsOf(g, d).length === 0);
