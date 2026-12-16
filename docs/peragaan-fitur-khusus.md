# Naskah peragaan Fitur Khusus (sekitar 15 menit)

Nomor seri, poin pelanggan, dan label barcode. Angka di bawah dihitung dari data contoh (`CTH...`) pada stok awal, tanpa pajak, dan poin Ibu Sari masih nol. Semua aturan yang bertanda **[perlu dicek di iPOS]** di `CLAUDE.md` masih sementara.

## Persiapan

1. `npx tsx prisma/data-contoh.ts` (aman diulang; menambah `CTH013 Kipas Angin Meja` yang memakai nomor seri, tanpa stok).
2. `npm run build`, lalu `npm run start`. Masuk dengan akun berhak penuh, pilih Cabang Utama, dan pastikan shift kasir terbuka.
3. Role selain admin perlu dicentang hak `serial`, `poin`, `tukarpoin`, dan `label` di **Role & Hak Akses**.

## 1. Aturan poin dan hadiah

**Penjualan > Aturan Poin & Hadiah**.

1. Centang "Belanja pelanggan terdaftar menghasilkan poin", nilai belanja `10000`, nilai 1 poin `100`. **Simpan aturan**.
2. Cari `CTH010`, isi `20` poin, **Simpan hadiah**.

## 2. Barang masuk dengan nomor seri

1. **Pembelian > Faktur Pembelian**, faktur baru: supplier `grosir`, barang `CTH013`, jumlah `3`, harga `140000`.
2. Klik **Nomor seri 0/3**. Ketik `KA-001` Enter, `KA-002` Enter, **Selesai**. Simpan draf, lalu **Posting faktur**: ditolak, "perlu 3 nomor seri, baru diisi 2".
3. **Ubah**, tambahkan `KA-003`, simpan, **Posting faktur**: berhasil.

## 3. Menjual barang berseri di kasir

1. Di **Kasir**: `F3`, pilih `sari`. Ketik `KA-001` Enter. Barang dan nomor serinya langsung masuk, 185.000.
2. Ketik `KA-001` lagi: ditolak, sudah ada di keranjang.
3. `F10`, `F9`, Enter. Ibu Sari mendapat **18 poin**.
4. Transaksi baru, ketik `KA-001`: **ditolak, nomor seri sudah terjual**.

## 4. Poin menjadi potongan

1. `F3` pilih `sari`, ketik `4*CTH010` Enter. Total 22.000. `F10`.
2. `F4`, ketik `19`, Enter: **ditolak, saldo poin hanya 18**.
3. Klik **Pakai 18**. Potongan 1.800, sisa tunai 20.200. `F9`, Enter.
4. Struk mencantumkan poin dipakai 18, didapat 2, dan saldo 2. Bagian yang dibayar poin tidak menghasilkan poin baru.

## 5. Poin ditukar barang

1. **Penjualan > Poin Pelanggan**, buka Ibu Sari. Koreksi: Tambah `50`, alasan `saldo awal poin`. Saldo **52**.
2. **Tukar dengan barang**, jumlah `3`: ditolak, saldo 52 dan dibutuhkan 60.
3. Jumlah `2`, **Tukar poin**. Saldo **12**, stok buku berkurang 2, dan **Lihat jurnal** menunjukkan beban 7.800.

## 6. Retur dan pembatalan

1. **Penjualan > Nota Kasir**, buka nota kipas angin, **Retur barang**: jumlah `1`, nomor seri `KA-001`, **Posting retur**. 18 poin dicabut, saldo menjadi **-6**, dan layar Tukar Poin menolak pelanggan ini.
2. Buka penukaran tadi di **Tukar Poin**, isi alasan, **Batalkan penukaran**. Buku kembali ke gudang, saldo **34**.
3. Batalkan nota yang dibayar dengan poin: 18 poin kembali dan 2 poin dicabut, saldo **50**.
4. **Persediaan > Nomor Seri**, cari `KA-001`: riwayatnya pembelian, penjualan kasir, retur jual, dan sekarang di stok.

## 7. Opname berseri

1. **Persediaan > Stok Opname**, lembar baru untuk Gudang Utama, jenis Elektronik saja.
2. Klik **Isi nomor seri**: `KA-001`, `KA-003`, `KA-009`, **Simpan hitungan**. Jumlahnya cocok (3), tetapi layar menunjukkan `KA-002` tidak ditemukan dan `KA-009` tidak tercatat.
3. **Posting opname**: kedua nomor itu dikoreksi.

## 8. Label barcode

**Master Data > Cetak Barcode**.

1. Pindai atau ketik `CTH001` dan `CTH007`. Untuk `CTH001` isi jumlah `30`.
2. Ukuran **Lembar A4, 3 x 8 label**, mulai dari label ke `6`. Pratinjau mengosongkan 5 label pertama.
3. **Cetak label**. Di jendela cetak: skala 100%, tanpa margin. Tanpa printer, simpan sebagai PDF.
4. Pindai hasilnya dengan kamera HP atau scanner, lalu bandingkan dengan kolom **Isi barcode**. Di **Kasir**, barcode yang sama memunculkan barang yang sama.
5. **Atur ukuran label > Tambah Ukuran**: lebar `40`, tinggi `20`, `2` kolom, **Susun otomatis**. Pratinjau langsung berubah. **Simpan ukuran**, lalu pakai di Cetak Barcode.

## Yang perlu dikatakan jujur bila ditanya

- Printer label sungguhan belum dicoba. Barcode sudah dirender Chrome pada kerapatan 203 dan 300 dpi, lalu dibaca lagi oleh pembaca buatan sendiri dan hasilnya sama dengan data.
- Barcode 13 angka di label selebar 33 mm hampir memenuhi label, karena itu layar meminta mencoba satu label dulu.
- Masa berlaku poin bisa diatur dan bawaannya tidak hangus. Poin sebagai potongan hanya ada di kasir, tidak di faktur penjualan.
- Barang rakitan yang berisi barang berseri ditolak.
