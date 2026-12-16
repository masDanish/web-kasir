export const MENUS = [
  "user",
  "role",
  "perusahaan",
  "nomor",
  "supplier",
  "pelanggan",
  "grup",
  "wilayah",
  "sales",
  "satuan",
  "jenis",
  "merek",
  "bank",
  "emoney",
  "gudang",
  // cabang: view = lihat, create = tambah cabang dan gudang pertamanya, update = ubah nama, zona waktu, dan aktif (delete tidak dipakai)
  "cabang",
  "akun",
  "perkiraan",
  "item",
  "promo",
  "saldoawal",
  "jurnal",
  // kasir: view = buka layar, create = jual dan shift, delete = batalkan nota (update tidak dipakai)
  "kasir",
  // kasirset: pengaturan printer struk, customer display, dan pajak kasir
  "kasirset",
  // pembelian: view = lihat, create = buat dan posting, update = ubah draf, delete = hapus draf dan batalkan
  "pesananbeli",
  "pembelian",
  "returbeli",
  // penjualan back office: arti aksi sama dengan pembelian
  "pesananjual",
  "penjualan",
  "returjual",
  // hargajual: update = ubah harga dan diskon manual di pesanan dan faktur penjualan (aksi lain tidak dipakai)
  "hargajual",
  // fakturpajak: view = lihat dan ekspor faktur pajak keluaran, update = isi nomor seri dan kode transaksi (aksi lain tidak dipakai)
  "fakturpajak",
  // limitkredit: update = izinkan faktur melewati limit kredit pelanggan (aksi lain tidak dipakai)
  "limitkredit",
  // persediaan: view = lihat, create = buat, hitung, dan posting, update = ubah draf, delete = hapus draf dan batalkan
  // opname: mengisi lembar termasuk create, jadi update tidak dipakai
  "itemmasuk",
  "itemkeluar",
  "opname",
  "transfer",
  // terimatransfer: update = terima atau tolak kiriman dari cabang lain (aksi lain tidak dipakai)
  "terimatransfer",
  // laporan persediaan: hanya view yang dipakai
  "stokminimum",
  "mutasi",
  // keuangan: view = lihat, create = catat, delete = batalkan (update tidak dipakai, dokumen langsung terposting)
  "bayarhutang",
  "bayarpiutang",
  "kasmasuk",
  "kaskeluar",
  "kastransfer",
  // saldo awal akuntansi. saldoakun: create = simpan atau ganti
  "saldoakun",
  "saldohutang",
  "saldopiutang",
  // tutupbuku: create = tutup bulan dan tahun, delete = buka lagi periode terakhir; berlaku untuk semua cabang
  "tutupbuku",
  // serial: view = cari nomor seri dan riwayatnya (aksi lain tidak dipakai)
  "serial",
  // poin: view = saldo dan riwayat poin pelanggan, create = koreksi, update = atur perolehan, nilai tukar, dan hadiah
  "poin",
  // tukarpoin: create = tukar poin dengan barang, delete = batalkan (update tidak dipakai)
  "tukarpoin",
  // label: view = cetak label barcode, create, update, dan delete = kelola ukuran dan isi label
  "label",
  // sandi: view = lihat, update = atur huruf pengganti harga pokok di label (aksi lain tidak dipakai)
  "sandi",
  // laporan (Modul 11), hanya view yang dipakai: satu hak untuk layar, cetak, dan ekspor tiap kelompok
  "lapmaster",
  "lappembelian",
  "lappenjualan",
  "laphutangpiutang",
  "lappersediaan",
  "lapakuntansi",
  // utilitas (Modul 12). umum dan tampilan: view = lihat, update = simpan
  "umum",
  "tampilan",
  // import: view = lihat riwayat dan templat, create = simpan hasil import (tetap butuh hak create atau update data yang diimpor)
  "import",
  // backup: view = lihat daftar, create = buat backup. Unduh, unggah, hapus, dan restore hanya untuk role Admin (*)
  "backup",
  // database: view = lihat daftar. Buat, ganti, dan hapus hanya untuk role Admin (*)
  "database",
];
export const ACTIONS = ["view", "create", "update", "delete"];
export const ALL = MENUS.flatMap((m) => ACTIONS.map((a) => `${m}.${a}`));
export function within(mine: string[], target: string[]) {
  return mine.includes("*") || target.every((p) => mine.includes(p));
}
