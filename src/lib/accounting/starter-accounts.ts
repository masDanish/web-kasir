import type { AccountType } from "../../generated/prisma/enums";

/**
 * Akun awal untuk pemasangan baru dan database baru, beserta kunci Setting Perkiraan yang memakainya.
 * Tanpa ini semua transaksi ditolak sampai akunnya diisi satu per satu. Susunannya usulan aplikasi ini,
 * bukan salinan daftar akun iPOS, dan boleh diubah di Daftar Perkiraan dan Setting Perkiraan.
 */
export const STARTER_ACCOUNTS: readonly {
  code: string;
  name: string;
  type: AccountType;
  cash?: boolean;
  keys: readonly string[];
}[] = [
  {
    code: "1100",
    name: "Kas Toko",
    type: "ASSET",
    cash: true,
    keys: ["PO_KAS", "BELI_TUNAI", "RB_TUNAI", "SO_KAS", "JUAL_TUNAI", "RJ_TUNAI", "BIAYA_POTONG"],
  },
  { code: "1101", name: "Kas Kasir", type: "ASSET", cash: true, keys: ["KSR_TUNAI"] },
  { code: "1102", name: "Bank", type: "ASSET", cash: true, keys: ["KSR_DEBIT", "JUAL_DEBIT"] },
  { code: "1103", name: "Piutang Kartu Kredit", type: "ASSET", keys: ["KSR_KK", "JUAL_KK"] },
  { code: "1104", name: "Saldo E-Money", type: "ASSET", keys: ["KSR_EMONEY", "JUAL_EMONEY"] },
  { code: "1105", name: "Uang Muka Pembelian", type: "ASSET", keys: ["PO_DP"] },
  { code: "1106", name: "Pajak Masukan", type: "ASSET", keys: ["BELI_PAJAK", "RB_PAJAK"] },
  // retur harus memakai akun piutang dan hutang yang sama dengan fakturnya
  { code: "1107", name: "Piutang Usaha", type: "ASSET", keys: ["JUAL_KREDIT", "RJ_KREDIT"] },
  { code: "1301", name: "Persediaan Barang", type: "ASSET", keys: ["ITEM_PERS"] },
  { code: "1302", name: "Transfer Antar Cabang", type: "ASSET", keys: ["TR_ANTAR"] },
  { code: "2101", name: "Pajak Keluaran", type: "LIABILITY", keys: ["KSR_PAJAK", "JUAL_PAJAK", "RJ_PAJAK"] },
  { code: "2102", name: "Hutang Usaha", type: "LIABILITY", keys: ["BELI_KREDIT", "RB_KREDIT"] },
  { code: "2103", name: "Uang Muka Penjualan", type: "LIABILITY", keys: ["SO_DP"] },
  { code: "3101", name: "Modal Awal Persediaan", type: "EQUITY", keys: ["SA_HPP"] },
  { code: "3201", name: "Penyeimbang Saldo Awal", type: "EQUITY", keys: ["HISTORICAL"] },
  { code: "3202", name: "Laba Ditahan", type: "EQUITY", keys: ["LABATAHAN"] },
  { code: "3203", name: "Laba Berjalan", type: "EQUITY", keys: ["LABAJALAN"] },
  { code: "4101", name: "Penjualan", type: "REVENUE", keys: ["ITEM_JUAL", "ITEM_NONINVENTORY"] },
  { code: "4102", name: "Pendapatan Jasa", type: "REVENUE", keys: ["ITEM_JASA"] },
  { code: "4103", name: "Potongan Penjualan", type: "REVENUE", keys: ["KSR_POT", "JUAL_POT", "RJ_POT"] },
  // retur beli tanpa faktur: biaya yang diganti supplier masuk ke sini, biaya yang dibayar terpisah menguranginya
  { code: "4104", name: "Pendapatan Biaya Lain", type: "REVENUE", keys: ["JUAL_BIAYA", "RB_BIAYA"] },
  { code: "4105", name: "Potongan Pelunasan Hutang", type: "REVENUE", keys: ["HU_POT"] },
  { code: "4201", name: "Pendapatan Lain-lain", type: "OTHER_INCOME", keys: ["KSR_BULAT", "JUAL_BULAT"] },
  { code: "5101", name: "Harga Pokok Penjualan", type: "COGS", keys: ["ITEM_HPP"] },
  {
    code: "5201",
    name: "Selisih dan Penyesuaian Persediaan",
    type: "EXPENSE",
    keys: ["IM_HPP", "IK_HPP", "OP_HPP"],
  },
  { code: "5301", name: "Potongan Pelunasan Piutang", type: "EXPENSE", keys: ["PI_POT"] },
  { code: "5401", name: "Beban Listrik dan Air", type: "EXPENSE", keys: [] },
  { code: "5402", name: "Beban Gaji", type: "EXPENSE", keys: [] },
  { code: "5403", name: "Beban Komisi Penjualan", type: "EXPENSE", keys: ["KSR_KOMISI", "JUAL_KOMISI", "RJ_KOMISI"] },
];
