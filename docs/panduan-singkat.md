# Panduan singkat pengguna

## Mulai

1. Buka alamat aplikasi, masuk dengan username dan password, lalu pilih cabang.
2. Pindah cabang: klik nama Anda di kanan atas, **Pindah cabang**. Ganti password di **Akun Saya**.
3. Lima kali salah password mengunci akun selama 15 menit.

Menu yang terlihat mengikuti hak akses Anda. Bila halaman menampilkan "Akses ditolak", minta admin mencentang haknya di **Pengaturan > Role & Hak Akses**.

## Menyiapkan toko (admin)

Kerjakan berurutan:

1. **Data Perusahaan**, **Nomor Transaksi**, dan **Pengaturan Umum** (tiga tab; bawaannya boleh dibiarkan). Logo struk dan layar pelanggan ada di **Pengaturan Kasir**.
2. **Daftar Perkiraan** dan **Setting Perkiraan**. Akun awal sudah tersedia dan boleh diubah.
3. **Satuan**, **Jenis**, **Merek**, **Gudang**, **Bank**.
4. **Supplier** dan **Pelanggan**, lalu **Item** beserta harganya. Data banyak bisa lewat **Import Excel**.
5. **Saldo Awal Item**, **Saldo Awal Hutang**, **Saldo Awal Piutang**, **Saldo Awal Perkiraan**.
6. **Role** dan **Pengguna**. Beri tiap orang hanya hak dan cabang yang dia perlukan.
7. Cabang lain: **Cabang** > **Tambah Cabang** (kode, nama, zona waktu, gudang pertama), lalu pindah ke cabang itu dan isi saldo awalnya. Akun dan format nomor disalin dari cabang yang sedang dipakai.

## Pekerjaan harian

| Pekerjaan | Menu |
| --- | --- |
| Berjualan di toko | Shift Kasir (buka) > Kasir > Shift Kasir (tutup) |
| Menjual secara kredit | Faktur Penjualan, lalu Pembayaran Piutang |
| Membeli barang | Pesanan Pembelian (boleh dilewati) > Faktur Pembelian > Pembayaran Hutang |
| Mengirim barang antar gudang atau cabang | Transfer Gudang; cabang tujuan menekan **Terima kiriman** |
| Menghitung stok fisik | Stok Opname |
| Mencatat biaya | Kas Keluar |
| Melihat hasil | Laporan: pilih menu, lalu **Jenis Laporan** dan saringannya. Bisa dicetak dan diekspor ke Excel atau CSV. Nomor transaksinya membuka dokumennya |
| Mencetak dokumen | Buka rincian dokumen, tekan **Cetak** (pilih kertas A4 atau ½ A4). Opname draf mencetak lembar hitung kosong |

Tombol di layar kasir: `F2` cari, `F3` pelanggan, `F4` jumlah, `F6` satuan, `F7` sales, `F8` nomor seri, `F10` bayar, `Ctrl+S` tahan nota, `Ctrl+O` buka nota yang ditahan. Ketik `3*kode` untuk tiga buah.

## Hal penting

- **Draf** belum mengubah apa pun. Stok, hutang, dan jurnal baru berubah setelah **Posting**.
- Dokumen yang sudah diposting tidak bisa diubah atau dihapus. Batalkan dengan alasan, lalu buat yang baru.
- Menutup bulan mengunci semua transaksi sampai tanggal itu, di semua cabang.
- Faktur dan dokumen stok boleh bertanggal mundur selama periodenya belum ditutup; HPP penjualan sesudahnya disesuaikan sendiri. Ditolak bila sesudah tanggal itu ada retur, pembatalan, transfer, atau opname barang yang sama.
- Buat backup sebelum import besar atau tutup tahun. Restore mengganti seluruh data.

## Bila ada masalah

| Yang terjadi | Penyebab yang biasa |
| --- | --- |
| "Shift belum dibuka" | Buka shift dulu di Shift Kasir |
| "Setting Perkiraan" belum lengkap | Akun untuk transaksi itu belum dipilih di cabang ini |
| Faktur kredit ditolak | Limit kredit pelanggan 0 atau terlampaui |
| "Periode sudah ditutup" | Tanggalnya ada di bulan yang sudah ditutup |
| Data tidak ditemukan | Dokumen milik cabang lain; pindah cabang dulu |
