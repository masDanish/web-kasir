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

## Belum dibandingkan

Layar ini belum dibuka saat pengecekan: susunan menu Master Data, Supplier, Pelanggan, Grup Pelanggan, Wilayah, Sales, Satuan, Jenis, Merek, Bank, E-Money, Gudang atau Dept, Promo, dan isi Daftar Item jenis Rakitan.
