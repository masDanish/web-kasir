# Perbandingan Akuntansi dengan iPOS 4.0.9.0

Dicek 22 Desember 2026 dengan membuka semua layar menu Akuntansi di iPOS 4.0 Pro FE versi 4.0.9.0 (database latihan): Daftar Perkiraan, Kas Masuk, Kas Keluar, Kas Transfer, Daftar Jurnal, Saldo Awal Perkiraan, Saldo Awal Hutang, Saldo Awal Piutang, dan Setting Perkiraan. Tidak ada data yang disimpan di iPOS.

Jawaban pemilik (2026-12-22, "sesuaikan dengan ipos"), ditafsirkan sebagai: (1) kelompok Pendapatan Lain dan Biaya Lain ditambahkan; (2) kode perkiraan baru berawalan nomor kelompok, perkiraan lama tidak diubah; (3) Saldo Awal Perkiraan hanya berisi perkiraan neraca, sedangkan persediaan, hutang, dan piutang terisi otomatis; (4) Kode Akun di Saldo Awal Hutang dan Piutang hanya ditampilkan; (5) Edit kas dan jurnal manual = yang lama dibatalkan lalu yang baru dicatat, Hapus = batalkan.

Semua yang bertanda "Ditambahkan" dikerjakan 22 dan 23 Desember 2026.

## Daftar Perkiraan

| iPOS | Web | Keadaan |
| --- | --- | --- |
| Tab Aktiva, Kewajiban, Modal, Pendapatan, HPP, Biaya, Pendapatan Lain, Biaya Lain, Semua Akun | Sama | Ditambahkan |
| Pohon Kode, Nama, Tipe (H/D) | Pohon Header dan Detail, urut kode | Ditambahkan |
| Kode Baru, Edit Item, Hapus | Sama; perkiraan yang sudah dipakai tidak bisa dihapus | Ada |
| Formulir: Tipe Perkiraan (Header / Detail), Kelompok, Posisi dibawah, Kode Perkiraan berawalan nomor kelompok, Nama, Kas / Bank | Sama. Kode tidak bisa diubah sesudah disimpan | Ditambahkan |

## Kas Masuk, Kas Keluar, Kas Transfer

| iPOS | Web | Keadaan |
| --- | --- | --- |
| Kata Kunci, Urut berdasar, 7 hari terakhir | Sama; "Semua tanggal" juga bisa dipilih | Ditambahkan |
| Kolom akun, keterangan, jumlah, User Buat, User Ubah | Sama | Ditambahkan; kolom Mata Uang tidak ada |
| Masuk ke Akun / Keluar dari Akun / Dari Akun, dengan saldonya | Sama | Ada |
| Rincian Dari Dana / Untuk Dana: Kode Akun, Keterangan, Total, Hapus Detail | Sama, keterangan per baris | Ditambahkan |
| Edit | Edit: transaksi lama dibatalkan dengan jurnal pembalik, transaksi baru bernomor baru. Perlu hak tambah dan hapus | Ditambahkan; berbeda dari iPOS yang mengedit langsung |
| Hapus | Hapus = batalkan, alasan wajib | Sengaja berbeda |
| Cetak | Cetak bukti A4 atau ½ A4 | Ada |

## Daftar Jurnal

| iPOS | Web | Keadaan |
| --- | --- | --- |
| Periode dari s/d, bawaan bulan ini; Kata Kunci | Sama; kata kunci mencari nomor, keterangan, dan akun | Ditambahkan |
| Baris per akun, dikelompokkan Tanggal lalu No Transaksi | Sama | Ditambahkan |
| Formulir: No Transaksi, Tanggal, Keterangan, Jenis (Jurnal / Penyesuaian), baris debet dan kredit, Hapus Detail | Sama; nomor dibuat saat disimpan | Ditambahkan |
| Edit dan Hapus | Hanya jurnal manual: dibalik dengan jurnal pembalik bertanggal hari ini. Jurnal dokumen diubah lewat dokumennya | Ditambahkan |
| Cetak | Cetak bukti jurnal | Ditambahkan |

## Saldo Awal Perkiraan

| iPOS | Web | Keadaan |
| --- | --- | --- |
| Panel Aktiva serta Kewajiban & Modal, total tiap panel | Sama | Ditambahkan |
| Persediaan dan Hutang Piutang langsung terhubung dari saldo awalnya | Sama, tidak bisa diketik | Ditambahkan |
| Selisih | Masuk ke Penyeimbang / Historical Balancing dan ditampilkan sebelum disimpan | Ada |
| Cek Saldo Awal | Membuka Laporan Neraca per tanggal saldo awal | Ditambahkan; isi layar iPOS-nya **[perlu dicek di iPOS]** |
| Cek Saldo Awal Sebelumnya | Pilih saldo awal lama yang sudah diganti, hanya dilihat | Ditambahkan **[perlu dicek di iPOS]** |

## Saldo Awal Hutang dan Piutang

| iPOS | Web | Keadaan |
| --- | --- | --- |
| Pilih supplier atau pelanggan, lalu grid No Transaksi, Tanggal, Tanggal JT, Kode Akun, Jumlah | Sama. Tanggal JT kosong = tanggal ditambah lama kredit | Ditambahkan |
| Kode Akun | Hanya ditampilkan, dari Setting Perkiraan, supaya buku besar sama dengan daftar faktur | Sengaja berbeda |
| Hapus Detail | Faktur lama itu dibatalkan | Ditambahkan |
| Hapus per Supplier / Pelanggan | Semua faktur lama pihak itu di cabang ini dibatalkan; ditolak seluruhnya bila ada yang sudah dibayar | Ditambahkan |
| Import Excel | Unduh templat, isi, unggah; maksimal 500 baris, satu baris salah berarti tidak ada yang disimpan | Ditambahkan |
| Edit baris tersimpan | Hapus Detail lalu isi lagi | Berbeda |

## Setting Perkiraan (Setting Akun)

| iPOS | Web | Keadaan |
| --- | --- | --- |
| Pilihan Dept / Gudang | Pilihan cabang yang boleh dibuka pengguna | Ditambahkan; pengaturan berlaku per cabang, bukan per gudang |
| Tab Data Item, Pembelian, Penjualan, Hutang Piutang, Lain-lain | Sama, dengan judul bingkai dan label yang sama | Ditambahkan |
| Pembayaran E-Money | Dipakai bila produk e-money tidak punya akun sendiri | Ditambahkan |
| Copy Setting, Refresh Akun, Simpan, Tutup | Sama; Simpan hanya menyimpan tab yang dibuka | Ditambahkan |
| Laba dan Rugi Selisih Kurs, Prive | Bisa diisi, belum dipakai | Belum ada mata uang asing |

## Laporan

Laba Rugi menampilkan Laba (rugi) usaha, lalu Pendapatan Lain dan Biaya Lain, baru laba bersih. Nama kelompok mengikuti iPOS: Aktiva, Modal, Biaya. Tutup tahun ikut menutup kedua kelompok baru.

Akun awal `4201 Pendapatan Lain-lain` masuk kelompok Pendapatan Lain hanya di database baru. Database lama tetap memakai kelompoknya semula sampai diubah lewat Edit Item.

## Yang belum atau sengaja tidak dibuat

- Mata uang asing.
- Transaksi kas dan jurnal yang tersimpan tidak pernah diubah langsung (aturan proyek); jejak yang lama tetap terlihat.
- Jam di tanggal kas dan jurnal tidak bisa diketik.
