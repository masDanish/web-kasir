# Perbandingan Master Data dengan iPOS 4.0.9.0

Dicek 16 Desember 2026 pada iPOS 4.0 Pro FE versi 4.0.9.0 (database latihan) dengan membaca label layarnya. Isi pilihan (combo box), centang, dan judul kolom tabel tidak terbaca dengan cara ini.

## Sudah dibandingkan: Daftar Item dan Data Item

| iPOS | Web | Keadaan |
| --- | --- | --- |
| Kata kunci, Cetak, Kartu Stok, Item Baru, Edit, Hapus | Daftar Item | Ada |
| Tipe Item, Urut berdasar | Saringan di Daftar Item | Ditambahkan 2026-12-16 |
| Dept. / Gudang di daftar | Kolom Stok dengan pilihan gudang | Ditambahkan 2026-12-16; arti saringannya perlu dicek di iPOS |
| Duplikasi | Tombol Duplikasi | Ditambahkan 2026-12-16; yang ikut disalin perlu dicek di iPOS |
| Data Umum: tipe, kode, nama, jenis, merek, rak, keterangan, satuan dasar, status jual | Formulir item | Ada |
| Data Umum: barcode, komisi sales | Formulir item baru, lalu Item > Satuan | Ditambahkan ke formulir 2026-12-16 |
| Satuan: konversi, barcode, harga pokok, komisi | Item > Satuan | Ada |
| Harga Jual: harga dan persen satuan dasar, pilihan harga jual | Formulir item baru, Item > Harga | Ada; isian cepat ditambahkan 2026-12-16 |
| Potongan Harga Jual, Grup Pelanggan | Item > Diskon | Ada |
| Lain-lain: stok minimum, supplier, gambar | Formulir item | Ada |
| Akunting: HPP, pendapatan jual, pendapatan jasa, persediaan, biaya non inventory | Formulir item | Ada |
| Data Pendukung Pajak: opsi barang/jasa, kode referensi Coretax | Formulir item | Ditambahkan 2026-12-16; belum dipakai di ekspor faktur pajak |
| Data Umum: Mata Uang | - | **Belum ada**, menyangkut semua transaksi (kurs, selisih kurs) |
| Data Umum: Dept / Gudang | - | **Belum ada**, artinya perlu dicek di iPOS |
| Satuan Salah | - | **Belum ada**, fungsinya perlu dicek di iPOS |
| Pilihan (centang) | Pengaturan item | Isi pilihannya belum terbaca |

## Sudah dibandingkan: daftar layar lain

Yang dibandingkan baru nama layar dan tombolnya. Isian formulir tambah atau ubahnya belum terbaca.

| iPOS | Web | Keadaan |
| --- | --- | --- |
| Daftar Supplier, Daftar Pelanggan: tambah, edit, hapus, cari | Supplier, Pelanggan | Ada |
| Tombol Saldo Awal di keduanya | Tombol saldo awal di tiap baris | Ditambahkan 2026-12-16 |
| Datasheet Harga Jual Item: kata kunci, jenis, satuan, rak, merek, tipe harga, simpan, ekspor dan import Excel | Daftar Harga Jual | Ditambahkan 2026-12-16; import memakai menu Import Excel; saringan satuan dan pilihan urutan tidak ada |
| Daftar Wilayah, Daftar Sub Wilayah | Wilayah (wilayah induk) | Ada, satu layar |
| Daftar Sales, Satuan, Jenis, Merek, Bank, E-Money | Menu yang sama | Ada |
| Dept./Gudang | Gudang dan Cabang | Ada; beda dept dan gudang perlu dicek di iPOS |
| Daftar Disk./Potongan | Promo | Ada; isian formulirnya belum dibandingkan |
| Barcode: pilih item, satuan, tipe harga, jumlah, ukuran label, preview | Cetak Barcode | Ada; desainer label bebas tidak ada, ukuran diatur lewat angka |
| Barcode: Print dari BarTender | - | **Belum ada**, perlu program BarTender |
| Kartu Stok: gudang, periode, saldo awal, total masuk dan keluar, saldo akhir, cetak | Kartu Stok Barang | Ada |
| Kartu Stok: Buka Transaksi | - | **Belum ada**, nomor transaksi belum bisa diklik |
| Sandi | - | **Belum ada**, fungsinya perlu dicek di iPOS |

## Belum dibandingkan

Formulir tambah atau ubah untuk supplier, pelanggan, sales, wilayah, bank, e-money, dept/gudang, dan potongan; Grup Pelanggan; isi kotak pilihan dan centang di semua layar.
