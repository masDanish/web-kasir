# Keterbatasan yang diketahui

Keadaan per 23 Desember 2026. Ditulis apa adanya untuk penilaian.

## Belum selesai

| Yang belum | Akibatnya | Cara sementara |
| --- | --- | --- |
| Tanggal mundur untuk semua keadaan | Transaksi bertanggal mundur diterima dan HPP sesudahnya dihitung ulang, tetapi ditolak bila sesudah tanggal itu ada retur, pembatalan, transfer, atau opname barang yang sama, untuk barang bernomor seri, dan untuk transfer gudang | Pakai tanggal hari ini, atau koreksi lewat item masuk dan keluar |
| Customer display lewat port serial | Perangkat teks lama tidak didukung | Jendela browser di monitor kedua |
| Fitur iPOS yang belum ditiru | Mata uang asing, barang konsinyasi, pengguna pengubah terakhir di daftar, dan tahun buku yang tidak berakhir Desember belum ada | - |
| Server online | Panduan dan berkasnya siap, tetapi belum dijalankan karena VPS dan domain belum ada | Peragaan di komputer lokal |

## Belum pernah diuji dengan alat atau berkas asli

- Printer struk, printer label, scanner barcode, dan monitor kedua. Cetakan dan barcode diuji lewat browser.
- Cetak dokumen di printer dot matrix atau kertas continuous form. Cetakan dokumen hanya untuk A4 dan ½ A4 (210 × 148 mm) lewat browser.
- Import iPos 3.x: memakai ekspor Excel yang kolomnya dipasangkan di layar. Berkas aslinya belum ada.
- Pemasangan dan restore di Linux.
- Restore dan laporan persediaan dengan data sangat besar. Buku besar dengan 200.000 baris jurnal perlu sekitar 6,5 detik.

## Aturan yang belum dicocokkan dengan iPOS

Aturan ini memakai asumsi yang wajar dan **perlu dicek di iPOS**:

- urutan sumber diskon, pembulatan, dan batas harga bertingkat;
- penutupan stok minus dan selisih HPP-nya;
- kode dokumen pembeli selain NPWP di ekspor Coretax. Berkasnya belum dicoba diunggah ke Coretax;
- perhitungan poin dan umur piutang;
- pembatalan retur dan transfer antar cabang;
- isi cabang baru (salinan Setting Perkiraan dan format nomor, akses Admin) dan zona waktu yang terkunci sesudah ada transaksi;
- susunan laporan dan arti tiap kunci Setting Perkiraan.

Daftar lengkapnya ada di `CLAUDE.md` bagian 6 dan 8, bertanda **[perlu dicek di iPOS]**.

## Batasan cara kerja

- Hak akses: batasan "menghapus barang" dan "mengganti jumlah" di kasir hanya di layar, server tidak bisa memeriksanya. Menyembunyikan kelompok menu bukan pengaman.
- Kasir: pembatalan nota berlaku untuk seluruh nota. Selisih shift tidak dijurnal otomatis. Uang retur nota tidak mengurangi hitungan laci. Biaya kartu dan QRIS belum dicatat. Supervisor belum bisa menutup shift orang lain.
- Pembelian dan penjualan: satu faktur untuk satu pesanan. Barang konsinyasi belum dibedakan. Promo berlaku sama di semua cabang; potongan Rp dihitung per satuan yang dijual dan tidak bisa digabung dengan persen dalam satu baris promo.
- Keuangan: satu pelunasan satu cara bayar (faktur penjualan boleh campuran), hanya faktur di cabang yang sama. BG dan cek yang belum cair masih terhitung sebagai hutang atau piutang di laporan, karena jurnalnya baru dibuat saat cair. Kelebihan bayar dan mata uang asing belum ada.
- Persediaan: kiriman antar cabang diterima atau ditolak seluruhnya. Stok minimum sama untuk semua cabang.
- Poin belum bisa dipakai di faktur penjualan, hanya di kasir.
- Laporan: pemegang hak Laporan Penjualan ikut melihat HPP dan laba. Batas akun per role hanya berlaku di Laporan Buku Besar.
- Kosongkan Data dengan saldo dipindah tidak membawa masa berlaku poin, draf, dan pesanan yang belum selesai.
- Backup terjadwal hanya di server yang memasang timernya, dan berkasnya di server yang sama sampai diunduh.

## Keamanan

- Lima kali salah password mengunci akun 15 menit. Akibatnya, orang yang tahu sebuah username bisa sengaja mengunci akun itu. Belum ada pembatasan per alamat IP.
- `npm audit` melaporkan 3 temuan tinggi, semuanya satu paket (`effect`) yang dipakai alat baris perintah Prisma, bukan oleh aplikasi yang melayani pengguna. Perbaikan otomatisnya menurunkan Prisma ke versi 6, jadi belum dipasang.
- Belum ada login dua langkah dan Content Security Policy untuk halaman.
