# Naskah peragaan Pembelian (sekitar 10 menit)

Angka di bawah dihitung dari data contoh (`CTH...`). Semua aturan yang bertanda **[perlu dicek di iPOS]** di `CLAUDE.md` masih sementara.

## Persiapan

1. `npx tsx prisma/data-contoh.ts` (aman diulang, akun dan supplier contoh ikut dibuat).
2. `npm run build`, lalu `npm run start`. Masuk dengan akun berhak penuh, pilih Cabang Utama.
3. Catat stok CTH001 di **Kartu Stok Barang**.

## 1. Pesanan pembelian (PO)

**Pembelian > Pesanan Pembelian > Buat pesanan**.

1. **Pilih supplier**: ketik `distributor`, Enter.
2. Ketik `2000000001001` (barcode dus) Enter. Satuan dus terpilih sendiri, harga terisi 60000.
3. Jumlah `10` Enter, harga Enter, diskon `5` Enter. Jumlah baris: 570.000.
4. Ketik `CTH002` Enter, jumlah `50` Enter, harga `3000` Enter, Enter. Jumlah baris: 150.000.
5. Pajak **Ditambahkan ke total**, tarif `11`. Total **799.200**.
6. **Simpan draf**, lalu **Posting pesanan**. Status: Menunggu barang. Stok dan hutang belum berubah.

## 2. Uang muka (DP)

1. Di rincian pesanan, isi `200000`, klik **Bayar DP**. Sisa DP: 200.000.
2. Lihat bagian **Hentikan pesanan**: selama masih ada sisa DP, pesanan tidak bisa ditutup atau dibatalkan.

## 3. Barang datang sebagian

1. Klik **Terima barang**. Ubah dus menjadi `6`, teh menjadi `0`, biaya lain `12000`. Total **391.620**.
2. **Simpan draf**. DP 200.000 diusulkan sendiri, "Menjadi hutang: Rp191.620". Klik **Posting faktur**.
3. HPP baris 354.000: harga setelah diskon 342.000 ditambah biaya 12.000. Pajak tidak masuk HPP.
4. Buka pesanannya: **Diterima sebagian**, dus diterima 6 sisa 4.

## 4. Sisa barang datang

1. **Terima barang**: sisa 4 dus dan 50 teh terisi sendiri. Coba `5` dus: ditolak karena melebihi sisa. Kembalikan ke `4`.
2. **Simpan draf**, total **419.580**. Bayar sekarang `100000` lewat transfer, **Posting faktur**. Sisa hutang **319.580**.
3. Status pesanan: **Selesai**.

## 5. Retur

1. Buka faktur pertama, **Retur barang**, jumlah dus `1`. Total retur **63.270**, seluruhnya memotong hutang.
2. **Posting retur**. Sisa hutang faktur pertama menjadi **128.350**.

## 6. History harga beli

**Pembelian > History Harga Beli**, barang `CTH001`: dua pembelian dengan harga sama 60.000, tetapi HPP per dus 59.000 dan 57.000 karena biaya lain.

## 7. Pembatalan

1. Buka faktur pertama: belum bisa dibatalkan karena sudah punya retur.
2. Buka returnya, isi alasan, **Batalkan retur**. Sisa hutang kembali 191.620.
3. Batalkan faktur pertama. Pesanan kembali **Diterima sebagian** dan sisa DP kembali 200.000.
4. **Jurnal**: setiap pembatalan punya jurnal pembalik, jurnal lama tidak dihapus.

## 8. Faktur terlambat diinput (tanggal mundur)

1. Buat item baru `DEMO01`, satuan pcs, harga pokok `5000`, harga jual `10000`. Jual 4 di kasir: stoknya -4, HPP sementara 20.000.
2. Buat faktur beli bertanggal **kemarin** (masih di bulan yang sama): `DEMO01` 10 pcs harga `4000`, lalu posting.
3. **Laba Rugi**: HPP barang itu menjadi **16.000** (4 x 4.000). Selisih 4.000 ada di **Jurnal** sebagai Penyesuaian HPP.

## Yang perlu dikatakan jujur bila ditanya

- Pelunasan hutang diperagakan di `docs/peragaan-keuangan.md`.
- Faktur bertanggal mundur diterima dan HPP penjualan sesudahnya dijurnal ulang sebagai penyesuaian. Ditolak bila sesudah tanggal itu ada retur, pembatalan, transfer, atau opname barang yang sama.
- Rakitan tidak bisa dibeli, hanya komponennya.
- Pesanan belum bisa dicetak.
