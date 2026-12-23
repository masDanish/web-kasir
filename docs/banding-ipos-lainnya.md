# Perbandingan Penjualan, Persediaan, Akuntansi, Laporan, dan Pengaturan dengan iPOS 4.0.9.0

Dicek 16 Desember 2026 dengan membuka semua menu iPOS 4.0 Pro FE versi 4.0.9.0 (database latihan). Master Data ada di `banding-ipos-master.md`, Pembelian di `banding-ipos-pembelian.md`. Semua yang bertanda "Ditambahkan" dikerjakan 16 Desember 2026.

## Penjualan

| iPOS | Web | Keadaan |
| --- | --- | --- |
| Pesanan: tanggal kirim | Tanggal kirim di formulir, daftar, rincian, dan cetakan | Ditambahkan |
| Daftar: saringan hari dan gudang, urutan, keterangan, pengguna | Daftar penjualan dan nota kasir | Ditambahkan |
| Faktur dibayar dengan beberapa cara sekaligus, termasuk e-money | Baris pembayaran di faktur, paling banyak 10 | Ditambahkan |
| Biaya lain ditambah atau tidak ditambah ke total | Biaya lain, dan Biaya ditanggung toko | Ditambahkan |
| Retur tanpa nomor jual; potong piutang faktur mana pun milik pelanggan itu | Retur tanpa faktur; potong piutang faktur lain | Ditambahkan |
| Faktur pajak: nomor seri, kode transaksi, ekspor XML Coretax dan CSV | Faktur Pajak Keluaran | Ditambahkan; kode dokumen pembeli selain NPWP perlu dicek |
| History harga jual: saringan sales, urutan | History Harga Jual | Ditambahkan |
| Laporan kasir per pengguna dan shift | Laporan Kasir per Shift | Ditambahkan |
| Struk: baris kosong, tampilkan pelanggan dan sales, jumlah lembar, keterangan | Pengaturan Kasir | Ditambahkan |
| Struk: logo | Pengaturan Kasir | Ditambahkan 23 Des 2026 |
| Struk: pemotong kertas otomatis, laci uang | - | **Belum ada**; diatur di driver printer |
| Retur memakai sales dan biaya lain | Komisi dihitung dari penjualan asalnya; tanpa biaya lain | Berbeda |

## Persediaan

| iPOS | Web | Keadaan |
| --- | --- | --- |
| Item masuk, item keluar, opname: pilih akun lawan | Pilihan Akun lawan; kosong berarti Setting Perkiraan | Ditambahkan |
| Opname dan saldo awal dari Excel | Unduh lembar, isi, lalu unggah | Ditambahkan |
| Transfer, mutasi, stok minimum, kartu stok, nomor seri | Sama | Ada |

Akun hutang, piutang, uang muka, dan persediaan ditolak sebagai akun lawan, supaya buku besar tetap sama dengan daftar faktur dan stok.

## Akuntansi

| iPOS | Web | Keadaan |
| --- | --- | --- |
| Setting Akun: Copy Setting | Salin dari cabang lain di Setting Perkiraan | Ditambahkan |
| Setting Akun: Pembulatan, BIAYA_POTONG | Kunci `JUAL_BULAT`, `KSR_BULAT`, `BIAYA_POTONG` | Ditambahkan |
| Kas, jurnal, saldo awal, proses bulanan dan tahunan | Sama; rinciannya di `banding-ipos-akuntansi.md` | Ada |
| Mata uang asing | - | **Belum ada** |

## Laporan

Ditambahkan: grafik item terbaik, harian, bulanan, dan kedatangan pelanggan; penjualan per wilayah dan sub wilayah; laba kotor per nota dan per item; pembelian per item; poin per pelanggan dan per bulan; piutang per sales dan per wilayah; item opname; item multi harga; laba rugi sejak awal tahun; kasir per shift. Susunan kolomnya tidak disalin dari iPOS.

## Pengaturan

Perbandingan lengkapnya di `banding-ipos-pengaturan.md`.

| iPOS | Web | Keadaan |
| --- | --- | --- |
| Pembulatan total ke pecahan terkecil | Pengaturan Umum, bawaannya mati | Ditambahkan; dibulatkan ke atas seperti iPOS |
| Pemeriksaan stok saat menjual | Peringatan, batas minimum, tolak, atau tidak diperiksa | Ditambahkan |
| Peringatan harga jual di bawah harga pokok | Pengaturan Umum | Ditambahkan |
| Pengingat hutang dan piutang jatuh tempo | Dashboard | Ditambahkan |
| Nomor otomatis supplier, pelanggan, dan sales | Nomor Transaksi, bagian Kode master otomatis | Ditambahkan |
| Ke Excel: item, supplier, pelanggan | Tombol Ke Excel di daftarnya | Ditambahkan; tanpa harga pokok |
| Kosongkan Data, dan Kosongkan Data Pindah Saldo | Pengaturan Database | Ditambahkan; data lama tetap tersimpan |
| Hak akses: akun yang boleh dibuka di Buku Besar | Role & Hak Akses | Ditambahkan; di iPOS paling banyak 4 akun, di web tanpa batas |
| Vacuum dan Reindex | - | Tidak dibuat: PostgreSQL merapikan sendiri |
| Periode akuntansi: bulan akhir periode selain Desember | - | **Belum ada** |

## Yang dicoba di iPOS

- **Pembulatan.** Total 10.100 dengan pecahan 500 menjadi 10.500; selisihnya masuk akun Pembulatan.
- **Biaya lain tidak ditambah.** Total tetap; jurnalnya debit Biaya, kredit akun `BIAYA_POTONG`.

## Cara kerja Kosongkan Data di web

1. Data aktif dibackup, lalu disalin ke database baru. Pengosongan dikerjakan di salinan itu.
2. Pada pilihan "saldo dipindah", sisa stok per lapisan biaya, faktur yang belum lunas, saldo akun, poin, dan nomor seri ditulis sebagai saldo awal. Laba yang sudah berjalan masuk Laba Ditahan.
3. Salinan dijadikan database aktif. Database lama tetap ada di daftar dan bisa dipakai lagi.

Masa berlaku poin tidak ikut dipindah; poinnya menjadi tanpa batas waktu. Draf dan pesanan yang belum selesai tidak ikut.
