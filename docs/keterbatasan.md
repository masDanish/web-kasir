# Keterbatasan yang diketahui

Keadaan per 15 Desember 2026. Ditulis apa adanya untuk penilaian.

## Belum selesai

| Yang belum | Akibatnya | Cara sementara |
| --- | --- | --- |
| Hitung ulang FIFO untuk transaksi bertanggal mundur | Transaksi stok yang tanggalnya lebih awal dari transaksi lain pada barang dan gudang yang sama ditolak | Pakai tanggal hari ini, atau koreksi lewat item masuk dan keluar |
| Customer display lewat port serial | Perangkat teks lama tidak didukung | Jendela browser di monitor kedua |
| Komisi per satuan (Item > Satuan) | Isiannya ada, tetapi tidak memengaruhi laporan komisi | Pakai komisi persen dan komisi nominal per barang di Sales |
| Cetak faktur, pesanan beli, dokumen persediaan, bukti kas dan pembayaran | Hanya struk, pesanan jual, penawaran, label, kartu stok, dan laporan yang bisa dicetak | Cetak dari laporan |
| Menambah cabang dari layar | Cabang baru hanya lewat skrip | Dibuat saat pemasangan |
| Server online | Panduan dan berkasnya siap, tetapi belum dijalankan karena VPS dan domain belum ada | Peragaan di komputer lokal |

## Belum pernah diuji dengan alat atau berkas asli

- Printer struk, printer label, scanner barcode, dan monitor kedua. Cetakan dan barcode diuji lewat browser.
- Import iPos 3.x: memakai ekspor Excel yang kolomnya dipasangkan di layar. Berkas aslinya belum ada.
- Pemasangan dan restore di Linux.
- Restore dan laporan persediaan dengan data sangat besar. Buku besar dengan 200.000 baris jurnal perlu sekitar 6,5 detik.

## Aturan yang belum dicocokkan dengan iPOS

Aturan ini memakai asumsi yang wajar dan **perlu dicek di iPOS**:

- urutan sumber diskon, pembulatan, dan batas harga bertingkat;
- penutupan stok minus dan selisih HPP-nya;
- perhitungan komisi sales, poin, dan limit kredit;
- pembatalan retur dan transfer antar cabang;
- susunan laporan dan arti tiap kunci Setting Perkiraan.

Daftar lengkapnya ada di `CLAUDE.md` bagian 6 dan 8, bertanda **[perlu dicek di iPOS]**.

## Batasan cara kerja

- Kasir: pembatalan nota berlaku untuk seluruh nota. Selisih shift tidak dijurnal otomatis. Uang retur nota tidak mengurangi hitungan laci. Biaya kartu dan QRIS belum dicatat. Supervisor belum bisa menutup shift orang lain.
- Pembelian dan penjualan: satu faktur untuk satu pesanan. Barang konsinyasi belum dibedakan. Promo per jenis atau merek, dan promo nominal, belum ada.
- Keuangan: satu pembayaran satu cara bayar, hanya faktur di cabang yang sama. Giro, kelebihan bayar, dan mata uang asing belum ada.
- Persediaan: kiriman antar cabang diterima atau ditolak seluruhnya. Stok minimum sama untuk semua cabang.
- Poin belum bisa dipakai di faktur penjualan, hanya di kasir.
- Laporan: pemegang hak Laporan Penjualan ikut melihat HPP dan laba.
- Backup terjadwal hanya di server yang memasang timernya, dan berkasnya di server yang sama sampai diunduh.

## Keamanan

- Lima kali salah password mengunci akun 15 menit. Akibatnya, orang yang tahu sebuah username bisa sengaja mengunci akun itu. Belum ada pembatasan per alamat IP.
- `npm audit` melaporkan 3 temuan tinggi, semuanya satu paket (`effect`) yang dipakai alat baris perintah Prisma, bukan oleh aplikasi yang melayani pengguna. Perbaikan otomatisnya menurunkan Prisma ke versi 6, jadi belum dipasang.
- Belum ada login dua langkah dan Content Security Policy untuk halaman.
