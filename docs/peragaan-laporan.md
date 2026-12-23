# Naskah peragaan Laporan (sekitar 15 menit)

Angka di bawah dihitung dari data contoh (`CTH...`) pada database yang belum punya transaksi lain, tanpa pajak, semuanya di hari yang sama. Susunan kolom dan beberapa aturan laporan masih sementara, lihat tanda **[perlu dicek di iPOS]** di `CLAUDE.md`.

## Persiapan

1. `npx tsx prisma/data-contoh.ts` (aman diulang; mengisi supplier utama barang contoh, kecuali `CTH013` yang sengaja dibiarkan kosong).
2. `npm run build`, lalu `npm run start`. Masuk dengan akun berhak penuh, pilih Cabang Utama, dan buka shift kasir.
3. Role selain admin perlu dicentang haknya di **Role & Hak Akses**: Laporan Master Data, Pembelian, Penjualan, Hutang Piutang, Persediaan, dan Akuntansi.

## 1. Transaksi yang akan dilaporkan

| No | Layar | Isi |
|---|---|---|
| 1 | Saldo Awal Perkiraan | `1100 Kas Toko` debit `1000000` |
| 2 | Faktur Pembelian | `grosir`, `CTH006` jumlah `10` harga `16000`, tanpa pembayaran |
| 3 | Faktur Pembelian | `minuman`, `CTH013` jumlah `2` harga `150000`, nomor seri `KL-001` dan `KL-002`, lunas tunai |
| 4 | Kasir | `2*CTH001` dan `KL-001`, sales Andi, kartu debit `93000`, sisanya tunai |
| 5 | Kasir | `CTH002`, tunai. Lalu batalkan notanya, alasan `salah barang` |
| 6 | Faktur Penjualan | `berkah`, `CTH006` jumlah `5` harga `18000`, sales Budi, kredit |
| 7 | Retur Penjualan | dari faktur nomor 6, jumlah `1` |
| 8 | Pembayaran Hutang | `grosir`, `60000` tunai |
| 9 | Kas Keluar | dari Kas Toko, `5401 Beban Listrik dan Air`, `25000` |
| 10 | Item Keluar | `CTH008` jumlah `1`, posting |
| 11 | Transfer Gudang | `CTH001` jumlah `10` ke gudang cabang kedua, kirim tanpa diterima |

## 2. Penjualan

Semua laporan ada di menu **Laporan**. Laporan yang disebut di naskah ini ada di bagian **Laporan tambahan** tiap kelompok; menu di atasnya adalah susunan iPOS (`banding-ipos-laporan.md`) dan jumlahnya sama. Untuk laporan berperiode, isi kedua tanggal dengan hari ini.

1. **Laporan Penjualan**: total **283.000**. Nota yang batal tampil dua kali, 5.000 dan -5.000, jadi nilainya nol.
2. **Laporan Retur Penjualan**: 18.000, seluruhnya memotong piutang.
3. **Laporan Penjualan per Item**: bersih **265.000**, HPP **217.000**, laba kotor **48.000**.
4. **Laporan Penjualan per Supplier**: Tanpa supplier 185.000, Grosir Sembako 72.000, Distributor Minuman 8.000. Jumlahnya tetap 265.000.
5. **Laporan Komisi Sales**: Andi **1.930**, Budi **1.080** (1.350 dikurangi 270 karena retur).
6. **Laporan Pembayaran dengan Kartu**: 93.000, Bank Contoh.

## 3. Hutang dan piutang

1. **Laporan Hutang Beredar**: `grosir` **100.000** (160.000 dikurangi 60.000). **Buku Bantu Hutang** menunjukkan urutannya.
2. **Laporan Piutang Beredar**: `berkah` **72.000**, jatuh tempo 14 hari lagi. Di **Laporan Umur Piutang** masuk kolom belum jatuh tempo.

## 4. Persediaan

1. **Laporan Mutasi Stok**: nilai akhir **5.981.700**. `CTH001` tinggal 238; yang 10 masih di perjalanan dan tampil di **Laporan Transfer Gudang**.
2. **Laporan Item Keluar**: `CTH008`, 3.100.
3. **Laporan Nomor Seri**: `KL-001` terjual, `KL-002` di stok. **Laporan History Nomor Seri** menunjukkan pembelian lalu penjualan.

## 5. Dari laporan ke neraca

1. **Laba Rugi**: pendapatan **265.000**, HPP 217.000, laba kotor 48.000, beban 31.110 (termasuk komisi sales 3.010), laba bersih **16.890**. Pendapatan sama dengan Penjualan per Item.
2. Klik **Penjualan** di Laba Rugi: **Buku Besar** akun itu terbuka, saldo akhirnya 265.000.
3. **Neraca Saldo**: saldo akhir debit dan kredit sama, **7.106.800**.
4. **Neraca Lajur**: baris Laba bersih 16.890 membuat setiap pasang kolom sama.
5. **Neraca**: aset **6.858.690** sama dengan kewajiban dan ekuitas. Persediaan 5.981.700, piutang 72.000, dan hutang 100.000 sama dengan laporannya masing-masing.

## 6. Cetak, ekspor, dan hak akses

1. Di Neraca Lajur klik **Cetak**: kertas mendatar, ada nama perusahaan, periode, cabang, dan pencetak. Simpan sebagai PDF lewat dialog cetak.
2. Di Laporan Penjualan klik **Ekspor CSV**, buka di Excel: angkanya bisa langsung dijumlahkan dan totalnya sama dengan layar.
3. Masuk dengan role tanpa hak Laporan Akuntansi: menunya hilang, dan alamat halaman maupun ekspornya ditolak.

## Yang perlu dikatakan jujur bila ditanya

- Dokumen yang dibatalkan tetap ada di tanggal aslinya dan muncul lagi sebagai baris minus di tanggal pembatalan, sama dengan jurnalnya.
- Pendapatan di Laba Rugi bisa berbeda dari Laporan Penjualan karena retur, pajak, potongan nota, dan biaya lain dicatat terpisah.
- HPP di Laba Rugi bisa berbeda dari Penjualan per Item bila pernah ada stok minus atau retur beli, karena penyesuaiannya dijurnal tanpa baris penjualan.
- Ekspor Excel (`.xlsx`) menyimpan angka sebagai angka. Ekspor CSV memakai desimal koma; Excel dengan pengaturan wilayah Inggris bisa salah membaca pecahannya.
- Cetakan dibatasi 5.000 baris dan ekspor 50.000 baris; totalnya tetap untuk semua baris.
- Pemegang hak Laporan Penjualan ikut melihat HPP dan laba kotor.
