export type AccountKey = { key: string; label: string; group: string };

const k = (group: string, key: string, label: string): AccountKey => ({ group, key, label });

// Sumber: daftar kunci pada tabel pengaturan akun iPOS. Label adalah tafsiran, cocokkan dengan layar iPOS.
export const ACCOUNT_KEYS: AccountKey[] = [
  k("Pembelian", "BELI_TUNAI", "Tunai"),
  k("Pembelian", "BELI_KREDIT", "Kredit (hutang)"),
  k("Pembelian", "BELI_POT", "Potongan"),
  k("Pembelian", "BELI_PAJAK", "Pajak"),
  k("Pembelian", "BELI_BIAYA", "Biaya lain"),

  k("Penjualan", "JUAL_TUNAI", "Tunai"),
  k("Penjualan", "JUAL_KREDIT", "Kredit (piutang)"),
  k("Penjualan", "JUAL_DEBIT", "Kartu debit"),
  k("Penjualan", "JUAL_KK", "Kartu kredit"),
  k("Penjualan", "JUAL_POT", "Potongan"),
  k("Penjualan", "JUAL_PAJAK", "Pajak"),
  k("Penjualan", "JUAL_BIAYA", "Biaya lain"),
  k("Penjualan", "JUAL_KOMISI", "Komisi"),
  k("Penjualan", "JUAL_BULAT", "Pembulatan total"),

  k("Kasir", "KSR_TUNAI", "Tunai"),
  k("Kasir", "KSR_KREDIT", "Kredit (piutang)"),
  k("Kasir", "KSR_DEBIT", "Kartu debit"),
  k("Kasir", "KSR_KK", "Kartu kredit"),
  k("Kasir", "KSR_POT", "Potongan"),
  k("Kasir", "KSR_PAJAK", "Pajak"),
  k("Kasir", "KSR_BIAYA", "Biaya lain"),
  k("Kasir", "KSR_KOMISI", "Komisi"),
  k("Kasir", "KSR_BULAT", "Pembulatan total"),

  k("Retur beli", "RB_TUNAI", "Tunai"),
  k("Retur beli", "RB_KREDIT", "Kredit (hutang)"),
  k("Retur beli", "RB_POT", "Potongan"),
  k("Retur beli", "RB_PAJAK", "Pajak"),
  k("Retur beli", "RB_BIAYA", "Biaya lain"),

  k("Retur jual", "RJ_TUNAI", "Tunai"),
  k("Retur jual", "RJ_KREDIT", "Kredit (piutang)"),
  k("Retur jual", "RJ_POT", "Potongan"),
  k("Retur jual", "RJ_PAJAK", "Pajak"),
  k("Retur jual", "RJ_BIAYA", "Biaya lain"),
  k("Retur jual", "RJ_KOMISI", "Komisi"),

  k("Pesanan beli dan jual", "PO_KAS", "Kas pesanan beli"),
  k("Pesanan beli dan jual", "PO_DP", "Uang muka pesanan beli"),
  k("Pesanan beli dan jual", "BLPO_DP", "Uang muka pesanan di pembelian (belum dipakai)"),
  k("Pesanan beli dan jual", "SO_KAS", "Kas pesanan jual"),
  k("Pesanan beli dan jual", "SO_DP", "Uang muka pesanan jual"),
  k("Pesanan beli dan jual", "JLSO_DP", "Uang muka pesanan di penjualan (belum dipakai)"),

  k("Item dan stok", "ITEM_PERS", "Persediaan (bawaan item baru)"),
  k("Item dan stok", "ITEM_HPP", "HPP (bawaan item baru)"),
  k("Item dan stok", "ITEM_JUAL", "Penjualan (bawaan item baru)"),
  k("Item dan stok", "ITEM_JASA", "Pendapatan jasa (bawaan item jasa)"),
  k("Item dan stok", "ITEM_NONINVENTORY", "Non inventori (bawaan item)"),
  k("Item dan stok", "IM_HPP", "Item masuk"),
  k("Item dan stok", "IK_HPP", "Item keluar"),
  k("Item dan stok", "OP_HPP", "Stok opname (selisih)"),
  k("Item dan stok", "SA_HPP", "Saldo awal stok"),
  // TR_ANTAR buatan aplikasi ini, tidak ada di daftar iPOS: lawan akun persediaan saat barang berpindah cabang
  k("Item dan stok", "TR_ANTAR", "Transfer antar cabang (akun yang sama di semua cabang)"),

  k("Hutang dan piutang", "HU_POT", "Potongan bayar hutang"),
  k("Hutang dan piutang", "PI_POT", "Potongan bayar piutang"),
  k("Hutang dan piutang", "HUPI_LBKURS", "Laba selisih kurs"),
  k("Hutang dan piutang", "HUPI_RGKURS", "Rugi selisih kurs"),

  k("Ekuitas", "HISTORICAL", "Historical balancing"),
  k("Ekuitas", "LABAJALAN", "Laba berjalan"),
  k("Ekuitas", "LABATAHAN", "Laba ditahan"),
  k("Ekuitas", "PRIVE", "Prive"),

  k("Belum jelas (cocokkan dengan iPOS)", "KI_KREDIT", "KI_KREDIT"),
  k("Belum jelas (cocokkan dengan iPOS)", "KI_PAJAK", "KI_PAJAK"),
  k("Belum jelas (cocokkan dengan iPOS)", "KI_BIAYA", "KI_BIAYA"),
  k("Belum jelas (cocokkan dengan iPOS)", "RKI_KREDIT", "RKI_KREDIT"),
  k("Belum jelas (cocokkan dengan iPOS)", "RKI_PAJAK", "RKI_PAJAK"),
  k("Belum jelas (cocokkan dengan iPOS)", "RKI_BIAYA", "RKI_BIAYA"),
  k("Belum jelas (cocokkan dengan iPOS)", "BIAYA_POTONG", "Biaya lain diambil dari (belum dipakai)"),
];
