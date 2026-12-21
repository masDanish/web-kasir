// Semua laporan, dikelompokkan menurut hak aksesnya. Laporan baru cukup ditambah di kelompoknya.
import { BOOK_REPORTS } from "./books";
import { DEBT_REPORTS } from "./debt";
import { PURCHASE_REPORTS, SALES_REPORTS } from "./documents";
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
import type { ReportGroup } from "./types";

export const REPORT_GROUPS: ReportGroup[] = [
  {
    slug: "master",
    title: "Laporan Master Data",
    description: "Barang, supplier, pelanggan, dan sales.",
    permission: "lapmaster.view",
    reports: MASTER_REPORTS,
  },
  {
    slug: "pembelian",
    title: "Laporan Pembelian",
    description: "Pesanan, faktur, dan retur pembelian, serta rekap per item.",
    permission: "lappembelian.view",
    reports: [...PURCHASE_REPORTS, purchaseDaily, purchasePerItem],
  },
  {
    slug: "penjualan",
    title: "Laporan Penjualan",
    description:
      "Pesanan, nota kasir, faktur, dan retur penjualan, rekap per item, supplier, dan wilayah, laba kotor, grafik, poin, komisi sales, pembayaran kartu, serta kasir per shift.",
    permission: "lappenjualan.view",
    reports: [
      ...SALES_REPORTS,
      ...SALES_SUMMARY_REPORTS,
      ...SALES_GROUP_REPORTS,
      ...SALES_CHART_REPORTS,
      ...SALES_MONEY_REPORTS,
      shiftReport,
    ],
  },
  {
    slug: "hutang-piutang",
    title: "Laporan Hutang Piutang",
    description: "Hutang dan piutang beredar, umur, mutasi, buku bantu, dan pembayarannya.",
    permission: "laphutangpiutang.view",
    reports: DEBT_REPORTS,
  },
  {
    slug: "persediaan",
    title: "Laporan Persediaan",
    description: "Item masuk, item keluar, opname, transfer gudang, mutasi stok, dan nomor seri.",
    permission: "lappersediaan.view",
    reports: [...STOCK_DOC_REPORTS, ...SERIAL_REPORTS],
  },
  {
    slug: "akuntansi",
    title: "Laporan Akuntansi",
    description:
      "Daftar perkiraan, kas masuk, kas keluar, transfer kas, jurnal, buku besar, neraca saldo, neraca lajur, laba rugi, dan neraca.",
    permission: "lapakuntansi.view",
    reports: [...BOOK_REPORTS, ...LEDGER_REPORTS, ...STATEMENT_REPORTS],
  },
];

export const findGroup = (slug: string) => REPORT_GROUPS.find((g) => g.slug === slug);
export function findReport(group: string, report: string) {
  const g = findGroup(group);
  const def = g?.reports.find((r) => r.slug === report);
  return g && def ? { group: g, def } : null;
}
