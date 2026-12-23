import type { IconName } from "@/components/nav-icon";

export type NavEntry = { label: string; href: string; icon: IconName; permission?: string };
export type NavSection = { title: string; icon?: IconName; flat?: boolean; links: NavEntry[] };

/** Isi menu samping. Menu baru ditambah di sini; izinnya dari `lib/core/permissions.ts`. */
export const NAVIGATION: NavSection[] = [
  { title: "Utama", flat: true, links: [{ label: "Dashboard", href: "/", icon: "dashboard" }] },
  {
    title: "Master Data",
    icon: "master",
    links: [
      { label: "Item", href: "/item", icon: "item", permission: "item.view" },
      { label: "Cari Item Cepat", href: "/item/cari", icon: "itemSearch", permission: "item.view" },
      { label: "Daftar Harga Jual", href: "/item/harga-massal", icon: "priceSheet", permission: "item.view" },
      { label: "Promo", href: "/promo", icon: "promo", permission: "promo.view" },
      { label: "Cetak Barcode", href: "/label", icon: "label", permission: "label.view" },
      { label: "Sandi Harga Pokok", href: "/sandi", icon: "costCode", permission: "sandi.view" },
      { label: "Supplier", href: "/supplier", icon: "supplier", permission: "supplier.view" },
      { label: "Pelanggan", href: "/pelanggan", icon: "customer", permission: "pelanggan.view" },
      { label: "Grup Pelanggan", href: "/grup", icon: "customerGroup", permission: "grup.view" },
      { label: "Sales", href: "/sales", icon: "sales", permission: "sales.view" },
      { label: "Wilayah", href: "/wilayah", icon: "region", permission: "wilayah.view" },
      { label: "Gudang", href: "/gudang", icon: "warehouse", permission: "gudang.view" },
      { label: "Satuan", href: "/satuan", icon: "unit", permission: "satuan.view" },
      { label: "Jenis", href: "/jenis", icon: "category", permission: "jenis.view" },
      { label: "Merek", href: "/merek", icon: "brand", permission: "merek.view" },
      { label: "Bank", href: "/bank", icon: "bank", permission: "bank.view" },
      { label: "E-Money", href: "/emoney", icon: "emoney", permission: "emoney.view" },
    ],
  },
  {
    title: "Pembelian",
    icon: "purchase",
    links: [
      { label: "Pesanan Pembelian", href: "/pembelian/pesanan", icon: "order", permission: "pesananbeli.view" },
      { label: "Faktur Pembelian", href: "/pembelian/faktur", icon: "invoice", permission: "pembelian.view" },
      { label: "Retur Pembelian", href: "/pembelian/retur", icon: "return", permission: "returbeli.view" },
      { label: "Pembayaran Hutang", href: "/pembelian/pembayaran", icon: "payOut", permission: "bayarhutang.view" },
      { label: "Status BG/Cek Hutang", href: "/pembelian/giro", icon: "giro", permission: "bayarhutang.view" },
      { label: "History Harga Beli", href: "/pembelian/harga", icon: "priceHistory", permission: "pembelian.view" },
    ],
  },
  {
    title: "Penjualan",
    icon: "selling",
    links: [
      { label: "Kasir", href: "/kasir", icon: "cashier", permission: "kasir.create" },
      { label: "Nota Kasir", href: "/kasir/nota", icon: "note", permission: "kasir.view" },
      { label: "Shift Kasir", href: "/kasir/shift", icon: "shift", permission: "kasir.view" },
      { label: "Pesanan Penjualan", href: "/penjualan/pesanan", icon: "order", permission: "pesananjual.view" },
      { label: "Faktur Penjualan", href: "/penjualan/faktur", icon: "invoice", permission: "penjualan.view" },
      { label: "Retur Penjualan", href: "/penjualan/retur", icon: "return", permission: "returjual.view" },
      { label: "Pembayaran Piutang", href: "/penjualan/pembayaran", icon: "payIn", permission: "bayarpiutang.view" },
      { label: "Status BG/Cek Piutang", href: "/penjualan/giro", icon: "giro", permission: "bayarpiutang.view" },
      {
        label: "Faktur Pajak Keluaran",
        href: "/penjualan/faktur-pajak",
        icon: "taxInvoice",
        permission: "fakturpajak.view",
      },
      { label: "Poin Pelanggan", href: "/poin", icon: "points", permission: "poin.view" },
      { label: "Tukar Poin", href: "/poin/tukar", icon: "reward", permission: "poin.view" },
      { label: "Aturan Poin & Hadiah", href: "/poin/aturan", icon: "pointRule", permission: "poin.view" },
      { label: "History Harga Jual", href: "/penjualan/harga", icon: "priceHistory", permission: "penjualan.view" },
      { label: "Pengaturan Kasir", href: "/kasir/pengaturan", icon: "cashierSettings", permission: "kasirset.view" },
    ],
  },
  {
    title: "Persediaan",
    icon: "stock",
    links: [
      { label: "Item Masuk", href: "/persediaan/masuk", icon: "stockIn", permission: "itemmasuk.view" },
      { label: "Item Keluar", href: "/persediaan/keluar", icon: "stockOut", permission: "itemkeluar.view" },
      { label: "Transfer Gudang", href: "/persediaan/transfer", icon: "transfer", permission: "transfer.view" },
      { label: "Stok Opname", href: "/persediaan/opname", icon: "opname", permission: "opname.view" },
      { label: "Kartu Stok Barang", href: "/kartu-stok", icon: "stockCard", permission: "item.view" },
      { label: "Nomor Seri", href: "/persediaan/serial", icon: "serial", permission: "serial.view" },
      { label: "Mutasi Stok", href: "/persediaan/mutasi", icon: "stockMutation", permission: "mutasi.view" },
      { label: "Stok Minimum", href: "/persediaan/minimum", icon: "lowStock", permission: "stokminimum.view" },
      { label: "Saldo Awal Item", href: "/saldo-awal", icon: "openingStock", permission: "saldoawal.view" },
    ],
  },
  {
    title: "Akuntansi",
    icon: "accounting",
    links: [
      { label: "Daftar Perkiraan", href: "/daftar-akun", icon: "account", permission: "akun.view" },
      { label: "Setting Perkiraan", href: "/perkiraan", icon: "accountSettings", permission: "perkiraan.view" },
      { label: "Kas Masuk", href: "/kas/masuk", icon: "cashIn", permission: "kasmasuk.view" },
      { label: "Kas Keluar", href: "/kas/keluar", icon: "cashOut", permission: "kaskeluar.view" },
      { label: "Kas Transfer", href: "/kas/transfer", icon: "cashTransfer", permission: "kastransfer.view" },
      { label: "Daftar Jurnal", href: "/jurnal", icon: "journal", permission: "jurnal.view" },
      {
        label: "Saldo Awal Perkiraan",
        href: "/saldo-awal/perkiraan",
        icon: "openingBalance",
        permission: "saldoakun.view",
      },
      {
        label: "Saldo Awal Hutang",
        href: "/saldo-awal/hutang",
        icon: "openingPayable",
        permission: "saldohutang.view",
      },
      {
        label: "Saldo Awal Piutang",
        href: "/saldo-awal/piutang",
        icon: "openingReceivable",
        permission: "saldopiutang.view",
      },
    ],
  },
  {
    title: "Laporan",
    icon: "report",
    links: [
      { label: "Laporan Master Data", href: "/laporan/master", icon: "reportMaster", permission: "lapmaster.view" },
      {
        label: "Laporan Pembelian",
        href: "/laporan/pembelian",
        icon: "reportPurchase",
        permission: "lappembelian.view",
      },
      {
        label: "Laporan Penjualan",
        href: "/laporan/penjualan",
        icon: "reportSales",
        permission: "lappenjualan.view",
      },
      {
        label: "Laporan Hutang Piutang",
        href: "/laporan/hutang-piutang",
        icon: "reportDebt",
        permission: "laphutangpiutang.view",
      },
      {
        label: "Laporan Persediaan",
        href: "/laporan/persediaan",
        icon: "reportStock",
        permission: "lappersediaan.view",
      },
      {
        label: "Laporan Akuntansi",
        href: "/laporan/akuntansi",
        icon: "reportBook",
        permission: "lapakuntansi.view",
      },
    ],
  },
  {
    title: "Proses Data",
    icon: "process",
    links: [
      { label: "Proses Bulanan dan Tahunan", href: "/tutup-buku", icon: "closing", permission: "tutupbuku.view" },
    ],
  },
  {
    title: "Pengaturan",
    icon: "config",
    links: [
      { label: "Pengaturan Umum", href: "/pengaturan/umum", icon: "general", permission: "umum.view" },
      { label: "Tema & Background", href: "/pengaturan/tampilan", icon: "appearance", permission: "tampilan.view" },
      { label: "Pengguna", href: "/pengguna", icon: "user", permission: "user.view" },
      { label: "Role & Hak Akses", href: "/role", icon: "role", permission: "role.view" },
      { label: "Data Perusahaan", href: "/perusahaan", icon: "company", permission: "perusahaan.view" },
      { label: "Cabang", href: "/cabang", icon: "branch", permission: "cabang.view" },
      { label: "Nomor Transaksi", href: "/nomor", icon: "transactionNumber", permission: "nomor.view" },
      { label: "Periode Transaksi", href: "/pengaturan/periode", icon: "period", permission: "tutupbuku.view" },
      { label: "Ke Excel", href: "/import/ekspor", icon: "exportExcel", permission: "import.view" },
      { label: "Import Excel", href: "/import", icon: "importExcel", permission: "import.view" },
      { label: "Import iPos 3.x", href: "/import/ipos3", icon: "importIpos", permission: "import.view" },
      { label: "Backup & Restore", href: "/backup", icon: "backup", permission: "backup.view" },
      { label: "Pengaturan Database", href: "/database", icon: "database", permission: "database.view" },
      { label: "Informasi", href: "/informasi", icon: "about" },
    ],
  },
];

/** Ikon halaman, diambil dari menu yang sedang aktif. */
export const iconOf = (href: string) => NAVIGATION.flatMap((g) => g.links).find((l) => l.href === href)?.icon;
