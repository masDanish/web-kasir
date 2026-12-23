# Matriks fitur

Keadaan per 16 Desember 2026. Nomornya mengikuti daftar 68 butir dari Modul 1 sampai 12. Butir yang disebut di beberapa modul (gambar item, Multi Diskon, 4 Sales, Jurnal) dihitung sekali.

- **Selesai**: bisa diperagakan dari layar menurut aturan yang dipakai proyek ini.
- **Sebagian**: ada bagian yang belum berjalan atau belum bisa dibuktikan; alasannya di kolom catatan.
- **Belum**: belum ada.

Kolom peragaan menunjuk naskah dan bagiannya, misalnya `beli 3` = `docs/peragaan-pembelian.md` bagian 3: `master` = `peragaan-master.md`, `kasir` = `peragaan-kasir.md`, `beli` = `peragaan-pembelian.md`, `jual` = `peragaan-penjualan.md`, `stok` = `peragaan-persediaan.md`, `uang` = `peragaan-keuangan.md`, `khusus` = `peragaan-fitur-khusus.md`, `lap` = `peragaan-laporan.md`, `util` = `peragaan-utilitas.md`.

## Akses (Modul 1)

| No | Butir | Menu | Data | Status | Peragaan | Catatan |
| ---: | --- | --- | --- | --- | --- | --- |
| 1 | User dan Multi Akses | Pengguna, Role & Hak Akses | User, Role, UserBranch | Selesai | `master 1` | Rincian menu Pengaturan di `banding-ipos-pengaturan.md` |
| 2 | Data Perusahaan | Data Perusahaan | Setting | Selesai | `master 2` |  |
| 3 | Nomor Transaksi | Nomor Transaksi | NumberFormat, NumberSequence | Selesai | `master 2` |  |

## Master (Modul 2)

| No | Butir | Menu | Data | Status | Peragaan | Catatan |
| ---: | --- | --- | --- | --- | --- | --- |
| 4 | Supplier | Supplier | Supplier | Selesai | `master 3` |  |
| 5 | Pelanggan dan Grup | Pelanggan, Grup Pelanggan, Wilayah | Customer, CustomerGroup, Region | Selesai | `master 3` | Tiga tipe potongan grup, dicocokkan dengan iPOS 4.0.9.0 |
| 6 | Sales | Sales | Salesperson | Selesai | `master 3, 9` | Empat sistem komisi, angkanya dicocokkan dengan iPOS 4.0.9.0 |
| 7 | Satuan, Jenis, Bank, Gudang | Satuan, Jenis, Bank, Gudang | Unit, Category, Bank, Warehouse | Selesai | `master 3` |  |
| 8 | Daftar Akun | Daftar Perkiraan | Account | Selesai | `master 4` |  |
| 9 | Setting Perkiraan | Setting Perkiraan | AccountMapping | Selesai | `master 4` | Arti tiap kunci perlu dicek di iPOS |

## Item (Modul 3)

| No | Butir | Menu | Data | Status | Peragaan | Catatan |
| ---: | --- | --- | --- | --- | --- | --- |
| 10 | Master Item | Item | Item | Selesai | `master 5` | Perbandingan dengan iPOS: `banding-ipos-master.md` |
| 11 | Jenis item (Barang, Jasa, Rakitan, Non Inventory) | Item | Item, AssemblyPart | Selesai | `master 5, 7` |  |
| 12 | Multi Satuan | Item > Satuan | ItemUnit | Selesai | `master 5, 7, 9` | Komisi per satuan dipakai sales bersistem Per Item |
| 13 | Multi Harga Jual | Item > Harga | ItemPrice | Selesai | `master 5, 7` | Batas jumlah bertingkat perlu dicek di iPOS |
| 14 | Item bergambar | Item > Foto | ItemImage | Selesai | `kasir 2` |  |
| 15 | Diskon bertingkat | Item > Diskon, Grup Pelanggan | GroupDiscount | Selesai | `master 5, 7` | Paling banyak 4 tingkat |

## Mesin stok (Modul 4)

| No | Butir | Menu | Data | Status | Peragaan | Catatan |
| ---: | --- | --- | --- | --- | --- | --- |
| 16 | Kartu Stok | Kartu Stok Barang | StockMovement | Selesai | `master 8` |  |
| 17 | Saldo Awal Item | Saldo Awal Item | Document, StockLayer | Selesai | `master 6` |  |
| 18 | Jurnal | Daftar Jurnal | Journal, JournalLine | Selesai | `uang 6` |  |

## Kasir (Modul 5)

| No | Butir | Menu | Data | Status | Peragaan | Catatan |
| ---: | --- | --- | --- | --- | --- | --- |
| 19 | Kasir POS | Kasir, Shift Kasir, Nota Kasir | Document, CashierShift | Selesai | `kasir 1 sampai 8` |  |
| 20 | Multi Diskon | Item, Grup Pelanggan, Promo | GroupDiscount, Promo | Selesai | `kasir 2, 5` | Promo per item, jenis, atau merek; persen atau Rp per satuan. Urutan diskon perlu dicek di iPOS |
| 21 | 4 Sales | Kasir (F7), Faktur Penjualan | DocumentSales | Selesai | `kasir 2` |  |
| 22 | Mini Printer | Pengaturan Kasir | Setting | Selesai | `kasir 4` | Lewat browser, 58 dan 80 mm; belum dicoba di printer struk |
| 23 | Customer Display | Kasir > Layar pelanggan | Setting | **Sebagian** | `kasir 2` | Jendela kedua berjalan; perangkat port serial tidak didukung |

## Pembelian (Modul 6)

| No | Butir | Menu | Data | Status | Peragaan | Catatan |
| ---: | --- | --- | --- | --- | --- | --- |
| 24 | PO | Pesanan Pembelian | Document, DocumentLine | Selesai | `beli 1` | Bisa dicetak untuk supplier; tanggal kirim; isi dari stok minimum |
| 25 | DP PO | Rincian pesanan pembelian | Payment, DepositUsage | Selesai | `beli 2` |  |
| 26 | Pembelian | Faktur Pembelian | Document, StockLayer | Selesai | `beli 3, 4` | Bisa dicetak; ubah harga jual dan cetak barcode dari faktur |
| 27 | Retur Beli | Retur Pembelian | Document, ReturnOffset | Selesai | `beli 5` | Bisa dicetak; dari faktur atau tanpa faktur |
| 28 | History Harga Beli | History Harga Beli | DocumentLine | Selesai | `beli 6` |  |

## Penjualan (Modul 7)

| No | Butir | Menu | Data | Status | Peragaan | Catatan |
| ---: | --- | --- | --- | --- | --- | --- |
| 29 | Pesanan Jual/Penawaran | Pesanan Penjualan | Document | Selesai | `jual 1, 2` | Bisa dicetak; tanggal kirim |
| 30 | DP Pesanan Jual | Rincian pesanan penjualan | Payment, DepositUsage | Selesai | `jual 3` |  |
| 31 | Penjualan Back Office | Faktur Penjualan | Document | Selesai | `jual 4, 5` | Bisa dicetak, dengan terbilang dan sisa tagihan; bayar campuran; faktur pajak dan ekspor Coretax |
| 32 | History Harga Jual | History Harga Jual | DocumentLine | Selesai | `jual 7` |  |
| 33 | Retur Jual | Retur Penjualan | Document, ReturnOffset | Selesai | `jual 6` | Bisa dicetak; dari faktur atau tanpa faktur |

## Persediaan (Modul 8)

| No | Butir | Menu | Data | Status | Peragaan | Catatan |
| ---: | --- | --- | --- | --- | --- | --- |
| 34 | Item Masuk | Item Masuk | StockDocument | Selesai | `stok 1` | Bisa dicetak |
| 35 | Item Keluar | Item Keluar | StockDocument | Selesai | `stok 2` | Bisa dicetak |
| 36 | Opname | Stok Opname | StockDocument | Selesai | `stok 5` | Lembar hitung kosong dan hasil bisa dicetak; bisa diisi dari Excel |
| 37 | Transfer Gudang | Transfer Gudang | StockDocument, StockLayer | Selesai | `stok 3, 4` | Bisa dicetak, dengan kolom periksa |
| 38 | Stok Minimum | Stok Minimum | Item, StockBalance | Selesai | `stok 6` |  |
| 39 | Kontrol Mutasi | Mutasi Stok | StockMovement | Selesai | `stok 7` |  |

## Keuangan (Modul 9)

| No | Butir | Menu | Data | Status | Peragaan | Catatan |
| ---: | --- | --- | --- | --- | --- | --- |
| 40 | Bayar Hutang | Pembayaran Hutang | Payment, PaymentAllocation | Selesai | `uang 3` | Bukti bisa dicetak; BG/cek dengan layar status cair |
| 41 | Bayar Piutang | Pembayaran Piutang | Payment, PaymentAllocation | Selesai | `uang 4` | Bukti bisa dicetak |
| 42 | Kas Masuk | Kas Masuk | CashTransaction | Selesai | `uang 5` | Bukti bisa dicetak |
| 43 | Kas Keluar | Kas Keluar | CashTransaction | Selesai | `uang 5` | Bukti bisa dicetak |
| 44 | Transfer Kas | Kas Transfer | CashTransaction | Selesai | `uang 5` | Bukti bisa dicetak |
| 45 | Saldo Awal Perkiraan | Saldo Awal Perkiraan | Journal | Selesai | `uang 1` |  |
| 46 | Saldo Awal Hutang Piutang | Saldo Awal Hutang, Saldo Awal Piutang | Document | Selesai | `uang 2` |  |
| 47 | Proses Bulanan dan Tahunan | Proses Bulanan dan Tahunan | ClosedPeriod, ItemMonthlyBalance | Selesai | `uang 7` |  |

## Fitur khusus (Modul 10)

| No | Butir | Menu | Data | Status | Peragaan | Catatan |
| ---: | --- | --- | --- | --- | --- | --- |
| 48 | Multi Serial | Nomor Seri | ItemSerial, SerialHistory | Selesai | `khusus 2, 3` |  |
| 49 | Cetak Barcode | Cetak Barcode, Sandi Harga Pokok | LabelTemplate, ItemUnit | Selesai | `khusus 8` | Belum dicoba di printer label |
| 50 | Point Pelanggan | Poin Pelanggan, Tukar Poin, Aturan Poin & Hadiah | PointMovement, PointReward | Selesai | `khusus 1, 4, 5` | Masa berlaku, masa pengumpulan, dan masa tukar bisa diatur |

## Laporan (Modul 11)

| No | Butir | Menu | Data | Status | Peragaan | Catatan |
| ---: | --- | --- | --- | --- | --- | --- |
| 51 | Master data | Laporan Master Data | dihitung dari transaksi | Selesai | `lap 6` |  |
| 52 | PO/Beli/Retur Beli | Laporan Pembelian | dihitung dari transaksi | Selesai | `beli 1, 3, 5` |  |
| 53 | Pesanan/Jual/Retur Jual/per Item | Laporan Penjualan | dihitung dari transaksi | Selesai | `lap 2` |  |
| 54 | per Supplier, Komisi, Kartu | Laporan Penjualan | dihitung dari transaksi | Selesai | `lap 2` |  |
| 55 | Hutang Piutang | Laporan Hutang Piutang | dihitung dari transaksi | Selesai | `lap 3` |  |
| 56 | Persediaan | Laporan Persediaan | dihitung dari transaksi | Selesai | `lap 4` |  |
| 57 | Daftar Perkiraan | Laporan Akuntansi | dihitung dari transaksi | Selesai | `lap 5` |  |
| 58 | Kas | Laporan Akuntansi | dihitung dari transaksi | Selesai | `lap 5` |  |
| 59 | Jurnal | Laporan Akuntansi | dihitung dari transaksi | Selesai | `lap 5` |  |
| 60 | Buku Besar | Laporan Akuntansi | dihitung dari transaksi | Selesai | `lap 5` |  |
| 61 | Neraca Saldo dan Lajur | Laporan Akuntansi | dihitung dari transaksi | Selesai | `lap 5` |  |
| 62 | Neraca dan Laba Rugi | Laporan Akuntansi | dihitung dari transaksi | Selesai | `lap 5` |  |

## Utilitas (Modul 12)

| No | Butir | Menu | Data | Status | Peragaan | Catatan |
| ---: | --- | --- | --- | --- | --- | --- |
| 63 | Pengaturan Umum dan Background | Pengaturan Umum, Tema & Background | Setting, AppImage | Selesai | `util 1` |  |
| 64 | Tema Window | Tema & Background | Setting | Selesai | `util 1` |  |
| 65 | Import Excel | Import Excel | ImportBatch | Selesai | `util 2` | Item, supplier, dan pelanggan juga bisa diekspor |
| 66 | Import iPos 3.x | Import iPos 3.x | ImportBatch | **Sebagian** | `util 3` | Lewat ekspor Excel; belum teruji dengan berkas asli |
| 67 | Backup dan Restore | Backup & Restore | berkas .wkb | Selesai | `util 4` |  |
| 68 | Pengaturan database | Pengaturan Database | database PostgreSQL | Selesai | `util 5` | Diartikan satu data usaha lengkap, sama dengan di iPOS; ada Kosongkan Data |

## Ringkasan

| Status | Jumlah |
| --- | ---: |
| Selesai | 66 |
| Sebagian | 2 (nomor 23, 66) |
| Belum | 0 |
| **Jumlah** | **68** |

Aturan yang belum dicocokkan dengan iPOS dicatat di `docs/keterbatasan.md`. Perbandingan tiap menu: `banding-ipos-master.md`, `banding-ipos-pembelian.md`, dan `banding-ipos-lainnya.md`.
