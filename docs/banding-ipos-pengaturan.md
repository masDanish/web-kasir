# Perbandingan Pengaturan dengan iPOS 4.0.9.0

Dicek 23 Desember 2026 dengan membuka layar menu Pengaturan di iPOS 4.0 Pro FE versi 4.0.9.0 (database latihan). Tidak ada yang disimpan di iPOS. Tab "Opsi Login Database" sengaja tidak dibuka.

Jawaban pemilik (2026-12-23): "sesuaikan dengan aplikasi ipos, jalankan saja". Semua pilihan baru bawaannya sama dengan perilaku sebelumnya, jadi tidak ada yang berubah sampai diatur.

## Tambah, edit, dan hapus

| Layar | Tambah | Edit | Hapus |
| --- | --- | --- | --- |
| Pengguna | Ada | Ada | Ada; ditolak bila sudah punya transaksi, cukup dinonaktifkan |
| Role & Hak Akses | Ada (di iPOS kelompoknya tetap) | Ada | Ada; ditolak bila masih dipakai pengguna |
| Nomor Transaksi | Tidak perlu, tiap jenis sudah punya format | Ada | Reset No Terakhir |
| Pengaturan Umum, Struk, Layar pelanggan, Tema | - | Ada | - |
| Periode Transaksi, Informasi | - | Hanya dilihat | - |

## Isi tiap layar

| iPOS | Web | Keadaan |
| --- | --- | --- |
| Daftar User: nama user, konfirmasi password, login dengan shift, login gudang | Pengguna | Ditambahkan; aksesnya per cabang, bukan per gudang |
| Kelompok Akses: tab Master, Transaksi, Laporan, Tampilan Menu, Pengaturan dan Lainnya, Akses Akun | Role & Hak Akses dengan tab yang sama | Ditambahkan |
| Kunci tanggal transaksi | Ubah tanggal, per menu | Ditambahkan; nomor memang selalu otomatis |
| Batasan akun, harga, potongan, komisi, harga pokok, dan stok | Tab Pengaturan dan Lainnya | Ditambahkan |
| Pengaturan Umum: Umum 1, Umum 2, Penjualan | Tiga tab yang sama | Ditambahkan |
| Gambar, merek, dan info di transaksi; batas baris pencarian | Pengaturan Umum | Ditambahkan |
| Tampil semua data atau yang masih dijual; satu baris per item atau per satuan | Pengaturan Umum | Ditambahkan |
| Pilih pelanggan menurut nama atau kode; konfirmasi ganti pelanggan | Pengaturan Umum | Ditambahkan |
| Model opname | Pengaturan Umum | Ditambahkan |
| Pembulatan puluhan, ratusan, ribuan, atau custom | Pengaturan Umum | Ditambahkan |
| Kop dari Data Perusahaan atau Gudang | Kop dari Data Perusahaan atau cabang | Ditambahkan |
| Cetak retur di printer umum atau mini | Halaman struk retur | Ditambahkan |
| Setting Nomor: 7 potongan, Digit, No Terakhir, Contoh, Reset | Nomor Transaksi | Ditambahkan; per cabang, bukan per gudang |
| Mini Printer: logo dan rasionya, label pembulatan | Pengaturan Kasir | Ditambahkan; lebar logo dalam mm |
| Customer Display: aktif, dua baris teks | Pengaturan Kasir | Ditambahkan; alat, interface, dan port tidak berlaku di browser |
| Data Perusahaan | Alamat baris kedua ditambahkan | Ditambahkan |
| Tema | 13 warna | Ditambahkan; nama dan rupa tema iPOS tidak disalin |
| Periode Transaksi | Periode Transaksi, hanya dilihat | Sebagian |
| Ke Excel | Ke Excel | Ditambahkan |
| Informasi | Informasi | Ditambahkan |

## Sengaja berbeda

- Reset No Terakhir dan No Terakhir yang lebih kecil ditolak bila nomornya sudah dipakai dokumen, supaya tidak ada nomor kembar.
- Role yang sudah ada tetap bekerja seperti semula. Batasan baru harus diatur sendiri.
- Menyembunyikan kelompok menu hanya mengatur tampilan. Halamannya tetap dijaga hak akses.

## Batasan yang hanya di layar

"Menghapus barang dari keranjang" dan "Mengganti jumlah barang" di kasir hanya mematikan tombolnya. Keduanya terjadi di browser sebelum nota disimpan, jadi server tidak bisa mengetahuinya.

## Tidak dibuat

| iPOS | Alasan |
| --- | --- |
| Model Tambah Item (Mode 1 atau 2) dan mode Kas Laci | Artinya belum diketahui **[perlu dicek di iPOS]** |
| Mode Akses Laporan: Sub Laporan | Artinya belum diketahui **[perlu dicek di iPOS]**; hak laporan diatur per kelompok |
| Bulan akhir periode selain Desember | Tutup tahun di web selalu Desember |
| Digit angka dan disain report | Format angka web tetap; susunan cetakan tidak bisa diubah |
| Edit bisa melihat data tanpa hak edit | Sudah ada halaman rincian dengan hak buka |
| Akses gudang lain | Diatur lewat akses cabang |
| Buka laci uang, pemotong kertas otomatis, kertas 40/32 kolom | Diatur di driver printer; struk web 58 atau 80 mm |
| Tombol detail item di kasir dan akses tombol buka transaksi | Belum dibuat |
