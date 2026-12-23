# Naskah peragaan Keuangan (sekitar 15 menit)

Angka di bawah dihitung dari data contoh (`CTH...`) pada database yang belum punya transaksi lain. Semua aturan yang bertanda **[perlu dicek di iPOS]** di `CLAUDE.md` masih sementara.

## Persiapan

1. `npx tsx prisma/data-contoh.ts` (aman diulang; menambah akun laba ditahan, penyeimbang, dan beban).
2. `npm run build`, lalu `npm run start`. Masuk dengan akun berhak penuh, pilih Cabang Utama.
3. Bagian 7 menutup periode untuk **semua cabang**. Kerjakan sampai langkah terakhirnya, supaya periodenya terbuka lagi.

Database yang dibuat sebelum Modul 13 masih menamai akun `1102` "Bank Contoh". Angkanya sama.

## 1. Saldo awal perkiraan

**Akuntansi > Saldo Awal Perkiraan**.

1. Panel **Aktiva**: `1100 Kas Toko` `5000000`, `1102 Bank` `10000000`.
2. Selisih **15.000.000** otomatis muncul di panel **Kewajiban & Modal** sebagai Penyeimbang / Historical Balancing. Persediaan, hutang, dan piutang tidak bisa diketik karena terhubung dari saldo awalnya sendiri.
3. **Simpan**, lalu **Lihat jurnal**: seimbang.

## 2. Saldo awal hutang dan piutang

1. **Akuntansi > Saldo Awal Hutang > Tambah**: supplier `grosir`, No Transaksi `LAMA-001`, tanggal bulan lalu, jumlah `750000`. **Simpan**.
2. **Akuntansi > Saldo Awal Piutang > Tambah**: pelanggan `berkah`, No Transaksi `LAMA-77`, tanggal hari ini, jumlah `300000`. **Simpan**.

## 3. Pembayaran hutang

1. **Pembelian > Faktur Pembelian**: beli kredit dari `grosir`, barang `CTH006` jumlah `5` harga `20000`, tanpa pajak. Total 100.000, posting tanpa pembayaran.
2. Di rincian fakturnya klik **Bayar hutang**. Ganti jumlahnya menjadi `40000`, tunai, **Simpan pembayaran**.
3. Buka lagi fakturnya: sisa hutang **60.000**.
4. Klik **Bayar hutang** lagi. Sekarang bayar dua faktur sekaligus: potongan faktur ini `10000`, isi **Uang untuk dibagikan** `800000`, klik **Bagikan dari jatuh tempo terdekat**. Faktur lama terisi 750.000 dan faktur ini 50.000.
5. Cara bayar **Transfer bank**, **Simpan pembayaran**. Kedua faktur lunas.

## 4. Pembayaran piutang

**Penjualan > Pembayaran Piutang > Terima pembayaran**, pelanggan `berkah`. Bayar `100000` dengan QRIS. Sisa `LAMA-77` menjadi **200.000**.

## 5. Kas masuk, kas keluar, kas transfer

1. **Kas Keluar**: dari Kas Toko, akun `5401 Beban Listrik dan Air`, `250000`.
2. **Kas Masuk**: ke Kas Toko, akun `4201 Pendapatan Lain-lain`, `50000`.
3. **Kas Transfer**: dari Kas Toko ke Bank, `1000000`.
4. Saldo di atas daftar: Kas Toko **3.760.000**, Bank **10.300.000**.

## 6. Jurnal manual

1. **Daftar Jurnal > Tambah**: debit `5402 Beban Gaji` `500000`, kredit `1100 Kas Toko` `400000`. **Simpan jurnal**: ditolak karena belum seimbang.
2. Ubah kreditnya menjadi `500000`, simpan. Lalu **Hapus** dari rinciannya: jurnal pembalik dibuat dan saldo kembali seperti semula.

## 7. Proses bulanan dan tahunan

1. **Kas Masuk** bertanggal **31 Desember tahun lalu**: ke Kas Toko, akun `4201`, `200000`.
2. **Proses Data > Proses Bulanan dan Tahunan**. Pilih bulan Desember tahun lalu, **Periksa**. Laba rugi Cabang Utama: 200.000.
3. Centang, **Tutup tahun**. Laba 200.000 dipindahkan ke Laba Ditahan.
4. Coba catat kas masuk bertanggal 31 Desember tahun lalu: **ditolak karena periodenya sudah ditutup**.
5. Tutup Januari. Coba buka lagi: Januari dulu, baru Desember. Laba ditahan kembali nol.

## 8. Pembatalan

Buka pembayaran hutang yang lewat transfer tadi, isi alasan, centang, **Batalkan pembayaran**. Sisa faktur lama kembali 750.000 dan faktur beli 60.000. Pembayaran lama tetap terlihat dengan status Dibatalkan.

## Yang perlu dikatakan jujur bila ditanya

- Satu pembayaran memakai satu cara bayar; kelebihan bayar dan mata uang asing belum ada.
- Pembayaran hanya untuk faktur di cabang yang sedang dibuka.
- Selisih shift dan kas laci kasir tidak dijurnal otomatis; dicatat lewat Kas Masuk atau Kas Keluar.
- Buku besar, neraca, dan laba rugi ada di menu Laporan, lihat `docs/peragaan-laporan.md`.
