// Semua laporan, dikelompokkan menurut hak aksesnya. Laporan baru cukup ditambah di kelompoknya.
import { PURCHASE_REPORTS, SALES_REPORTS } from "./documents";
import { MASTER_REPORTS } from "./master";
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
    description: "Pesanan, faktur, dan retur pembelian.",
    permission: "lappembelian.view",
    reports: PURCHASE_REPORTS,
  },
  {
    slug: "penjualan",
    title: "Laporan Penjualan",
    description: "Pesanan, nota kasir, faktur, dan retur penjualan.",
    permission: "lappenjualan.view",
    reports: SALES_REPORTS,
  },
];

export const findGroup = (slug: string) => REPORT_GROUPS.find((g) => g.slug === slug);
export function findReport(group: string, report: string) {
  const g = findGroup(group);
  const def = g?.reports.find((r) => r.slug === report);
  return g && def ? { group: g, def } : null;
}
