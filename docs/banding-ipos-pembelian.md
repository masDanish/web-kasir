# Perbandingan Pembelian dengan iPOS 4.0.9.0

Dicek 16 Desember 2026 dengan membuka semua layar menu Pembelian di iPOS 4.0 Pro FE versi 4.0.9.0 (database latihan) dan mencoba beberapa transaksi di sana. Dicek lagi 21 Desember 2026: tombol akun, Setting Biaya, Detail Item, laporan, dan Pengaturan Umum.

## Layar dan isiannya

| iPOS | Web | Keadaan |
| --- | --- | --- |
| Pesanan Pembelian: supplier, gudang, barang, potongan, pajak, biaya, DP | Pesanan Pembelian | Ada |
| Pesanan: tanggal kirim | Tanggal kirim di formulir, rincian, cetakan, dan daftar | Ditambahkan 2026-12-16 |
| Pesanan: Cek Stok Minimum | Tombol Isi dari stok minimum | Ditambahkan 2026-12-16; saringan jenis dan rentang kode diganti kotak cari |
| Pesanan: jumlah pesan dan jumlah terima di daftar | Kolom Dipesan dan Diterima | Ditambahkan 2026-12-16 |
| Pesanan: jenis Pembelian atau Konsinyasi | - | **Belum ada** |
| Daftar Pembelian: barang, potongan, pajak, biaya, kredit, jatuh tempo | Faktur Pembelian | Ada |
| Pembelian: Detail Item, history harga beli supplier itu | Tautan History harga di baris barang, sudah tersaring supplier | Disamakan 2026-12-16 |
| Pembelian: Ubah Harga Jual | Tautan Ubah harga jual di baris barang | Ditambahkan 2026-12-16; perlu hak ubah item |
| Pembelian: Cetak Barcode | Tombol Cetak barcode di faktur terposting, jumlah label = jumlah beli | Ditambahkan 2026-12-16 |
| Pembelian: pertanyaan apakah harga pokok master diperbarui | Selalu mengikuti pembelian terakhir | Berbeda, sengaja |
| Saringan daftar: N hari terakhir, dept/gudang, urutan; kolom keterangan dan pengguna | Daftar pesanan, faktur, retur, dan pembayaran | Ditambahkan 2026-12-16; bawaannya semua tanggal, di iPOS 7 hari |
| Kolom pengguna pengubah terakhir | "diubah ..." di daftar dan "Diubah oleh" di rincian pesanan dan faktur | Ditambahkan 2026-12-21 |
| Pembelian: tombol akun kecil di Pajak, Biaya Lain, dan Tunai | Akun pajak, akun biaya lain, dan akun kas di formulir faktur | Ditambahkan 2026-12-21; akun Kredit dan DP tetap dari Setting Perkiraan |
| Pembelian: Setting Biaya, "Biaya tidak ditambah dengan Total" atau "ditambah dengan Total" | Pilihan Biaya lain: ditambahkan ke total atau dibayar terpisah dari akun kas | Ditambahkan 2026-12-21; bawaan web tetap "ditambahkan", bawaan iPOS "tidak ditambah" |
| Detail Item: potongan persen atau Rp per satuan | Pilihan % atau Rp/sat di tiap baris pesanan dan faktur | Ditambahkan 2026-12-21; persen bertingkat (10+5) tetap ada, tambahan web |
| Pembelian: tombol item baru | Tombol Item baru (tab baru) | Ditambahkan 2026-12-21 |
| Pembelian: panel keterangan supplier | Alamat, kota, telepon, kontak, dan keterangan di bawah pilihan supplier | Ditambahkan 2026-12-21 |
| Pembelian: Sub Total jumlah | Jumlah barang (baris dan total jumlah) di kaki formulir | Ditambahkan 2026-12-21 |
| Pesanan: akun DP dan Pembayaran Hutang: Kode Akun | Pilihan Akun kas saat bayar tunai | Ditambahkan 2026-12-21 |
| Retur: potongan, pajak, dan biaya lain dengan tombol akun | Retur tanpa faktur: diskon nota, biaya lain dua cara, akun pajak dan biaya | Ditambahkan 2026-12-21; retur dari faktur mengikuti fakturnya |
| Pengaturan Umum, Umum 2: Pajak Pada Menu Pembelian | Pajak bawaan pembelian dan tarifnya | Ditambahkan 2026-12-21 |
| Laporan Pembelian Harian | Laporan Pembelian Harian | Ditambahkan 2026-12-21 |
| Laporan: saringan user | Saringan Pembuat di laporan pesanan, pembelian, dan retur | Ditambahkan 2026-12-21 |
| Laporan per item: tipe Barang, Jasa, Rakitan, Non Inventory | Saringan Tipe barang | Ditambahkan 2026-12-21; satu pilihan, bukan centang |
| Daftar Pembayaran: tunai atau Cek/BG | Pembayaran Hutang, cara bayar BG/Cek | Ditambahkan 2026-12-16 |
| Status Lunas BG/Cek: saringan, tanggal lunas, total, cetak | Status BG/Cek Hutang, dan Piutang di menu Penjualan | Ditambahkan 2026-12-16 |
| Retur Pembelian tanpa nomor beli | Retur tanpa faktur | Ditambahkan 2026-12-16 |
| Retur: Potong Hutang ke faktur mana pun milik supplier itu | Potong hutang di formulir retur | Ditambahkan 2026-12-16; faktur asal tetap dipotong lebih dulu |
| History Harga Beli: barang, tanggal, supplier, urutan bertingkat | History Harga Beli | Ada; pilihan urutan ditambahkan 2026-12-16 |

## Yang dicoba di iPOS

- **Stok minimum.** Barang dengan stok minimum 20 diusulkan 20, baik saat stoknya 0 maupun 5. Jadi usulannya sebesar stok minimum, bukan kekurangannya. Batas yang dipakai: stok lebih kecil atau sama dengan stok minimum. Laporan Stok Minimum di web ikut memakai batas ini.
- **BG/Cek.** Hutang 5.000 dibayar BG 3.000. Sisa yang bisa dibayar langsung menjadi 2.000, tetapi jurnal belum ada. Setelah BG ditandai lunas, jurnalnya muncul: debit hutang, kredit bank.

## Cara web menghitungnya

- **BG/Cek yang belum cair.** Sisa di faktur sudah berkurang. Laporan hutang dan piutang masih menghitungnya sebagai hutang atau piutang, supaya sama dengan buku besar. Susunan laporan iPOS untuk keadaan ini perlu dicek.
- **BG/Cek yang ditolak bank.** Batalkan pembayarannya: sisa tagihan muncul lagi. Bila belum cair, tidak ada jurnal yang dibuat.
- **Retur tanpa faktur.** Barang diambil menurut FIFO. Selisih nilai retur dengan biayanya masuk HPP. Biaya lain yang ditambahkan ke total dikredit ke akun biaya (bawaan Biaya lain retur beli), artinya supplier menggantinya; yang dibayar terpisah didebit ke akun biaya dan dikredit dari kas pilihan.
- **Biaya lain faktur** (2026-12-21, **[perlu dicek di iPOS]**: jurnal faktur baru di database latihan tidak muncul, jadi perlakuannya belum bisa dilihat). Ditambahkan ke total: ikut hutang. Dibayar terpisah: tidak masuk total dan hutang, kas pilihan dikredit. Akun biaya lain kosong: biaya masuk harga pokok barang (seperti sebelumnya); diisi: biaya didebit ke akun itu dan harga pokok tidak bertambah. Di iPOS, harga pokok tetap 1.000 pada kedua cara dengan akun biaya bawaan.
- **Potongan Rp per satuan.** Nilai baris = (harga - potongan) x jumlah, dibulatkan ke sen. Potongan melebihi harga ditolak.

## Belum ada

- Pembelian konsinyasi.
- Mata uang asing, menunggu kepastian pembimbing.
- Membatalkan tanda cair saja. Yang bisa dibatalkan adalah pembayarannya.
