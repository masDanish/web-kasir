// Kunci Setting Perkiraan. Susunan tab, bingkai, dan label mengikuti layar "Setting Akun" iPOS 4.0.9.0
// (dilihat 2026-12-22). `group` = judul bingkai, `tab` = tab tempatnya.
export const ACCOUNT_TABS = ["Data Item", "Pembelian", "Penjualan", "Hutang Piutang", "Lain-lain"] as const;
export type AccountTab = (typeof ACCOUNT_TABS)[number];
export type AccountKey = { key: string; label: string; group: string; tab: AccountTab };

const keys = (tab: AccountTab, group: string, rows: [string, string][]): AccountKey[] =>
  rows.map(([key, label]) => ({ tab, group, key, label }));

export const ACCOUNT_KEYS: AccountKey[] = [
  ...keys("Data Item", "Data Akun Perkiraan", [
    ["ITEM_HPP", "Harga Pokok Penjualan"],
    ["ITEM_JUAL", "Pendapatan Jual"],
    ["ITEM_JASA", "Pendapatan Jasa"],
    ["ITEM_PERS", "Persediaan"],
    ["ITEM_NONINVENTORY", "Non Inventory"],
  ]),
  ...keys("Data Item", "Data Akun Saldo Awal, Item Masuk & Keluar", [
    ["IM_HPP", "Item Masuk"],
    ["IK_HPP", "Item Keluar"],
    ["OP_HPP", "Item Opname"],
    ["SA_HPP", "Saldo Awal Item"],
  ]),
  // buatan aplikasi ini, tidak ada di iPOS: lawan akun persediaan saat barang pindah cabang
  ...keys("Data Item", "Tambahan aplikasi ini", [["TR_ANTAR", "Transfer Antar Cabang (akun sama di semua cabang)"]]),

  ...keys("Pembelian", "Data Akun Pembelian", [
    ["BELI_POT", "Potongan Pembelian"],
    ["BELI_PAJAK", "Pajak Pembelian"],
    ["BELI_BIAYA", "Biaya Lain - Lain"],
    ["BELI_TUNAI", "Pembayaran Tunai / DP"],
    ["BELI_KREDIT", "Pembayaran Kredit"],
    ["BLPO_DP", "Uang Muka pd Pesanan"],
  ]),
  ...keys("Pembelian", "Data Akun Pesanan Pembelian / PO", [
    ["PO_DP", "Titip Uang Muka Pesanan"],
    ["PO_KAS", "Kas Uang Muka Pesanan"],
  ]),
  ...keys("Pembelian", "Data Akun Retur Pembelian", [
    ["RB_POT", "Potongan"],
    ["RB_PAJAK", "Pajak"],
    ["RB_BIAYA", "Biaya Lain - Lain"],
    ["RB_TUNAI", "Pembayaran Tunai / DP"],
    ["RB_KREDIT", "Pembayaran Kredit"],
  ]),

  ...keys("Penjualan", "Data Akun Penjualan", [
    ["JUAL_POT", "Potongan Penjualan"],
    ["JUAL_PAJAK", "Pajak Penjualan"],
    ["JUAL_BIAYA", "Biaya Lain - Lain"],
    ["JUAL_TUNAI", "Pembayaran Tunai / DP"],
    ["JUAL_DEBIT", "Pembayaran Debit"],
    ["JUAL_KK", "Pembayaran Kartu Kredit"],
    ["JUAL_EMONEY", "Pembayaran E-Money"],
    ["JUAL_KREDIT", "Pembayaran Kredit"],
    ["JUAL_KOMISI", "Komisi Sales"],
    ["JLSO_DP", "Uang Muka pd Pesanan"],
    ["JUAL_BULAT", "Pembulatan"],
  ]),
  ...keys("Penjualan", "Data Akun Kasir", [
    ["KSR_POT", "Potongan Penjualan"],
    ["KSR_PAJAK", "Pajak Penjualan"],
    ["KSR_BIAYA", "Biaya Lain - Lain"],
    ["KSR_TUNAI", "Pembayaran Tunai"],
    ["KSR_DEBIT", "Pembayaran Debit"],
    ["KSR_KK", "Pembayaran Kartu Kredit"],
    ["KSR_EMONEY", "Pembayaran E-Money"],
    ["KSR_KREDIT", "Pembayaran Kredit"],
    ["KSR_KOMISI", "Komisi Sales"],
    ["KSR_BULAT", "Pembulatan"],
  ]),
  ...keys("Penjualan", "Data Akun Retur Penjualan", [
    ["RJ_POT", "Potongan"],
    ["RJ_PAJAK", "Pajak"],
    ["RJ_BIAYA", "Biaya Lain - Lain"],
    ["RJ_TUNAI", "Pembayaran Tunai / DP"],
    ["RJ_KREDIT", "Pembayaran Kredit"],
    ["RJ_KOMISI", "Komisi Sales"],
  ]),
  ...keys("Penjualan", "Data Akun Pesanan Penjualan / SO", [
    ["SO_DP", "Titip Uang Muka Pesanan"],
    ["SO_KAS", "Kas Uang Muka Pesanan"],
  ]),

  ...keys("Hutang Piutang", "Data Akun Hutang Piutang", [
    ["HU_POT", "Potongan Hutang"],
    ["PI_POT", "Potongan Piutang"],
    ["HUPI_LBKURS", "Laba Selisih Kurs"],
    ["HUPI_RGKURS", "Rugi Selisih Kurs"],
  ]),

  ...keys("Lain-lain", "Modal dan Laba", [
    ["PRIVE", "Prive"],
    ["LABATAHAN", "Laba Ditahan"],
    ["LABAJALAN", "Laba Tahun Berjalan"],
    ["HISTORICAL", "Penyeimbang / Historical Balancing"],
    ["BIAYA_POTONG", "Biaya Lain diambil dari"],
  ]),
  // ada di tabel pengaturan iPOS tetapi tidak tampil di layar Setting Akun-nya; artinya belum diketahui
  ...keys("Lain-lain", "Tidak tampil di layar iPOS", [
    ["KI_KREDIT", "KI_KREDIT"],
    ["KI_PAJAK", "KI_PAJAK"],
    ["KI_BIAYA", "KI_BIAYA"],
    ["RKI_KREDIT", "RKI_KREDIT"],
    ["RKI_PAJAK", "RKI_PAJAK"],
    ["RKI_BIAYA", "RKI_BIAYA"],
  ]),
];
