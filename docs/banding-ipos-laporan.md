# Perbandingan Laporan dengan iPOS 4.0.9.0

Dicek 23 Desember 2026 dengan membuka semua layar menu Laporan di iPOS 4.0 Pro FE versi 4.0.9.0 (database latihan) dan melihat 105 pratinjau cetaknya. Tidak ada data yang disimpan di iPOS.

Jawaban pemilik (2026-12-23, "sesuaikan dengan ipos saja"), ditafsirkan sebagai: (1) layar laporan tidak punya tombol tambah, edit, dan hapus karena iPOS juga tidak punya; nomor transaksi di laporan membuka dokumennya, dan di sana dokumen diubah atau dibatalkan sesuai hak; (2) kop cetakan memakai logo usaha sendiri; (3) laporan web yang tidak ada di iPOS tetap ada, dipisah di "Laporan tambahan".

## Kerangka

| iPOS | Web | Keadaan |
| --- | --- | --- |
| Satu layar per menu dengan daftar Jenis Laporan | Sama; berpindah jenis membawa saringan yang sudah diisi | Ditambahkan |
| Saringan "dari s/d" untuk kode, nomor, dan nama | Sama, dengan saran kode (500 pertama) | Ditambahkan |
| Periode tanggal, sebagian dengan jam; sebagian per bulan dan tahun | Sama | Ditambahkan |
| Urut Berdasar dan Naik / Turun | Ada di daftar master dan laporan per item; laporan lain urut tetap | Sebagian |
| Kelompok dengan Sub Total, Total, dan kotak Total Keseluruhan | Sama, dihitung database untuk seluruh isi, bukan per halaman | Ditambahkan |
| Kop: logo, judul, nama, alamat, telepon, periode di kanan | Sama. Logo diunggah di Data Perusahaan | Ditambahkan |
| Cetak, ekspor dari pratinjau | Cetak browser (juga PDF), Ekspor Excel, Ekspor CSV | Ada; tanpa kirim email |
| Disain (mengubah susunan cetakan) | Tidak ada | Tidak dibuat |
| Kolom Mata Uang dan Rate | Tidak ada, web hanya memakai rupiah | Tidak dibuat |

## Isi tiap menu

| Menu | Jenis Laporan |
| --- | --- |
| Master | Daftar Item (Harga Pokok, Harga Jual, Tanpa Harga, Bergambar, Lengkap), Multi Harga, Supplier, Pelanggan, Sales |
| Pembelian | Pesanan (Rekap, Detail), Pembelian (Rekap, Detail, Harian), Retur (Rekap, Detail), Per Item (Per Item, Per Jenis, Per Supplier) |
| Penjualan | Pesanan (4), Penjualan (8), Retur (2), Per Item (8), Retur Per Item (4), Per Supplier (2), Per Wilayah (5), Komisi (2), Kartu Bayar (2), E-Money (2), Point (2), Grafik (4), Csv Faktur Pajak |
| Hutang dan Piutang | Beredar, Sudah Jatuh Tempo, Umur (sampai > 120 hari), Buku Bantu, Mutasi, Per Transaksi, Pembayaran; khusus piutang: Per Sales (2) dan Per Wilayah (6) |
| Persediaan | Item Masuk, Item Keluar, Opname (3), Transfer, Item Serial, Serial History, Mutasi (2) |
| Akuntansi | Daftar Perkiraan, Kas (3), Laba Kotor Jual Rekap, Analisa Laba Jual Detail, Daftar Jurnal, Jurnal Tidak Seimbang, Buku Besar, Neraca Saldo, Neraca Lajur, Neraca, Laba Rugi, Laba Rugi YTD |

## Sengaja berbeda

- Nota yang dibatalkan tetap tampil di tanggal aslinya, lalu dikurangkan di tanggal batalnya, supaya laporan sama dengan buku besar **[perlu dicek di iPOS]**.
- Kolom "Lainnya" (QRIS, transfer, e-money, poin, DP) dan "Potong DP" ditambahkan, supaya jumlah kolom bayar sama dengan total.
- Barang berstok kosong ikut tampil di Daftar Item sejak awal; di iPOS harus dicentang.
- Sub Total laporan retur adalah jumlah nilai bersih barangnya; potongan nota retur tanpa faktur sudah termasuk di harga barisnya, jadi kolom potongannya nol.
- Wilayah tidak punya kode di web, jadi yang tampil hanya namanya.
- Neraca dan Laba Rugi bertingkat menurut akun induk. Akun tanpa induk tampil langsung di bawah kelompoknya.

## Perlu dicek di iPOS

- Susunan Pesanan Penjualan Detail dan Grafik Bulanan (pratinjaunya kosong saat dicek), Analisa Laba Jual Detail (tidak terlihat penuh), dan beberapa laporan Piutang yang disamakan dengan versi Hutang.
- Arti kolom Harga Pokok di Opname; di web isinya nilai selisih.
- Per Wilayah Per Jenis Per Merek; di web berisi penjualan, retur, HPP, dan laba.
