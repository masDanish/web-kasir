# Naskah peragaan Persediaan (sekitar 12 menit)

Angka di bawah dihitung dari data contoh (`CTH...`) yang stoknya belum pernah dipakai. Bila kasir, pembelian, atau penjualan sudah diperagakan lebih dulu, jumlah dan nilai akhirnya berbeda, tetapi alurnya sama. Semua aturan yang bertanda **[perlu dicek di iPOS]** di `CLAUDE.md` masih sementara.

## Persiapan

1. `npx tsx prisma/data-contoh.ts` (aman diulang). Skrip ini juga menyiapkan Gudang Toko Contoh, dan Gudang Cabang Contoh di cabang kedua.
2. Skrip itu juga memberi semua pengguna ber-role Admin akses ke cabang kedua. Pengguna lain dicentang cabangnya di **Pengaturan > Pengguna**.
3. `npm run build`, lalu `npm run start`. Masuk dengan akun berhak penuh, pilih Cabang Utama.
4. Buka shift di **Penjualan > Kasir**. Dipakai di bagian 5.

Pindah cabang: klik nama pengguna di kanan atas, **Pindah cabang**.

## 1. Item masuk

**Persediaan > Item Masuk > Buat item masuk**, gudang **Gudang Utama**.

1. Ketik `2000000001001` (barcode dus air mineral) Enter. Satuan dus terpilih sendiri, harga pokok 60.000 terisi.
2. Jumlah `2` Enter, harga pokok `62000` Enter. Nilai baris: 124.000.
3. Ketik `CTH010` Enter, jumlah `5` Enter, Enter. Total nilai **143.500**.
4. Keterangan `bonus supplier`, **Simpan draf**. Stok belum berubah.
5. **Posting item masuk**, lalu **Lihat jurnal**: Persediaan bertambah 143.500.

## 2. Item keluar

**Persediaan > Item Keluar > Buat item keluar**, gudang **Gudang Utama**.

1. Ketik `CTH008` Enter, jumlah `100`. Peringatan merah: stoknya hanya 80.
2. Ubah menjadi `3`, keterangan `kemasan rusak`, **Simpan draf**, **Posting item keluar**.
3. Harga pokoknya diambil dari stok yang masuk paling dulu: 3.100 per pcs, nilai **9.300**.

## 3. Transfer antar gudang

**Persediaan > Transfer Gudang > Buat transfer**, dari **Gudang Utama** ke **Gudang Toko Contoh**.

1. Ketik `2000000001001` Enter, jumlah `1`, **Simpan draf**, **Posting transfer**. Statusnya langsung **Diterima**.
2. Nilainya **60.000** (24 x 2.500), bukan 62.000: yang berangkat barang lama. Tidak ada jurnal karena nilai persediaan cabang tidak berubah.

## 4. Transfer ke cabang lain

1. Buat transfer lagi, ke **Gudang Cabang Contoh**. Muncul keterangan bahwa barang menunggu diterima.
2. Ketik `CTH004` Enter, jumlah `40`, **Simpan draf**, **Kirim barang**. Statusnya **Dalam perjalanan**, nilainya **108.000**.
3. Pindah ke cabang kedua, buka **Transfer Gudang**: "1 kiriman menunggu diterima". **Lihat kiriman > Rincian > Terima kiriman**.
4. **Lihat jurnal**: persediaan cabang ini bertambah 108.000. Cabang Utama punya jurnal pasangannya.
5. Kembali ke Cabang Utama. Transfer yang sudah diterima tidak bisa dibatalkan pengirim.

## 5. Stok opname sambil berjualan

**Persediaan > Stok Opname > Buat opname**, gudang **Gudang Utama**, barang yang dimuat: jenis **Makanan**.

1. Empat barang dimuat. Stok sistem belum ditampilkan di lembar.
2. Biskuit Kelapa: ganti satuan ke **dus**, isi `5` Enter. Stok sistem 72 pcs, selisih **-12 pcs**.
3. Gula Pasir `51` Enter: selisih **+1 kg**. Mi Instan Goreng `158` Enter: selisih **-2 pcs**. Beras dibiarkan kosong.
4. Di tab lain, buka **Kasir** dan jual 3 Mi Instan Goreng dari Gudang Utama.
5. Kembali ke lembar, **Posting opname**. Tiga barang dikoreksi, beras dikeluarkan dari lembar. Total nilai selisih **-71.500**.
6. Stok mi sekarang **155**: 158 hasil hitungan dikurangi 3 yang terjual. Penjualan tidak perlu dihentikan selama opname.

## 6. Stok minimum

1. **Item**, ubah `CTH009`, isi stok minimum `10`.
2. **Persediaan > Stok Minimum**: Deterjen Bubuk, stok 2, kurang **8 pcs**. Angka di dashboard ikut berubah.

## 7. Mutasi stok

1. **Persediaan > Mutasi Stok**, periode bulan ini, gudang **Gudang Utama**. Mi Instan Goreng: masuk 200, keluar 45, akhir 155.
2. Ganti ke **Semua gudang**: total nilai akhir **5.688.400**, sama dengan saldo akun Persediaan cabang ini. Masuk dan keluar mi menjadi 240 dan 85 karena kiriman antar cabang melewati gudang "Barang dalam perjalanan"; saldo akhirnya tetap 155.
3. Klik nama barangnya untuk membuka kartu stok. Kembali, lalu **Cetak**.

## 8. Pembatalan

1. Buka opname tadi, isi alasan, **Batalkan opname**. Stok mi menjadi 157, gula 50, biskuit 72.
2. Buka transfer ke Gudang Toko Contoh, batalkan: barang kembali dengan biaya semula.
3. **Jurnal**: setiap pembatalan punya jurnal pembalik, jurnal lama tidak dihapus.

## Yang perlu dikatakan jujur bila ditanya

- Kiriman antar cabang diterima atau ditolak seluruhnya, belum bisa sebagian.
- Dokumen persediaan dan lembar hitung opname belum bisa dicetak; yang bisa dicetak laporan stok minimum, mutasi, dan kartu stok.
- Item masuk dan item keluar boleh bertanggal mundur, HPP sesudahnya disesuaikan. Ditolak bila sesudah tanggal itu ada retur, pembatalan, transfer, atau opname barang yang sama.
- Isian nomor seri di dokumen persediaan diperagakan di `docs/peragaan-fitur-khusus.md`.
