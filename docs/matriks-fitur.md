# Matriks fitur

Keadaan per 14 Desember 2026.

**Daftar ini baru memuat 52 dari 68 butir.** Nama 16 butir lainnya tidak ada di repo maupun di catatan pengerjaan, jadi tidak ditebak. Kirimkan daftar lengkapnya supaya bisa diperiksa dan diisi.

- **Selesai**: bisa diperagakan dari layar dan punya skrip uji.
- **Sebagian**: ada bagian yang belum berjalan atau belum bisa dibuktikan; alasannya di kolom catatan.
- **Belum**: belum ada.

Kolom peragaan menunjuk naskah dan bagiannya, misalnya `beli 3` = `docs/peragaan-pembelian.md` bagian 3: `kasir` = `peragaan-kasir.md`, `beli` = `peragaan-pembelian.md`, `jual` = `peragaan-penjualan.md`, `stok` = `peragaan-persediaan.md`, `uang` = `peragaan-keuangan.md`, `khusus` = `peragaan-fitur-khusus.md`, `lap` = `peragaan-laporan.md`, `util` = `peragaan-utilitas.md`.

## Master data

| No | Butir | Menu | Data | Status | Peragaan | Catatan |
| ---: | --- | --- | --- | --- | --- | --- |
| 1 | Item dengan gambar | Item, Foto | Item, ItemImage | Selesai | `kasir 2` |  |
| 2 | Multi nomor seri per barang | Persediaan > Nomor Seri | ItemSerial, SerialHistory | Selesai | `khusus 2, 3` |  |
| 3 | Cetak barcode dan rancang label | Master Data > Cetak Barcode | LabelTemplate, ItemUnit | Selesai | `khusus 8` | Belum dicoba di printer label |
| 4 | Poin pelanggan dan tukar poin | Poin Pelanggan, Tukar Poin, Aturan Poin | PointMovement, PointReward | Selesai | `khusus 1, 4, 5` |  |

## Pembelian

| No | Butir | Menu | Data | Status | Peragaan | Catatan |
| ---: | --- | --- | --- | --- | --- | --- |
| 5 | Pesanan pembelian (PO) | Pesanan Pembelian | Document, DocumentLine | Selesai | `beli 1` |  |
| 6 | Uang muka pembelian (DP) | Rincian pesanan | Payment, DepositUsage | Selesai | `beli 2` |  |
| 7 | Pembelian | Faktur Pembelian | Document, StockLayer | Selesai | `beli 3, 4` |  |
| 8 | Retur pembelian | Retur Pembelian | Document, ReturnOffset | Selesai | `beli 5` |  |
| 9 | History harga beli | History Harga Beli | DocumentLine | Selesai | `beli 6` |  |
| 10 | Pembayaran hutang | Pembayaran Hutang | Payment, PaymentAllocation | Selesai | `uang 3` |  |

## Penjualan

| No | Butir | Menu | Data | Status | Peragaan | Catatan |
| ---: | --- | --- | --- | --- | --- | --- |
| 11 | Penjualan kasir | Kasir, Shift Kasir, Nota Kasir | Document, CashierShift | Selesai | `kasir 1 sampai 8` |  |
| 12 | Multi diskon | Item, Grup Pelanggan, Promo | GroupDiscount, Promo | Selesai | `kasir 2, 5` | Urutan diskon perlu dicek di iPOS |
| 13 | Sampai 4 sales per nota | Kasir (F7), Faktur Penjualan | DocumentSales, Salesperson | Selesai | `kasir 2` |  |
| 14 | Pesanan dan penawaran harga | Pesanan Penjualan | Document | Selesai | `jual 1, 2` |  |
| 15 | Uang muka penjualan (DP) | Rincian pesanan | Payment, DepositUsage | Selesai | `jual 3` |  |
| 16 | Penjualan back office | Faktur Penjualan | Document | Selesai | `jual 4, 5` |  |
| 17 | History harga jual | History Harga Jual | DocumentLine | Selesai | `jual 7` |  |
| 18 | Retur penjualan | Retur Penjualan | Document, ReturnOffset | Selesai | `jual 6` |  |
| 19 | Pembayaran piutang | Pembayaran Piutang | Payment, PaymentAllocation | Selesai | `uang 4` |  |

## Persediaan

| No | Butir | Menu | Data | Status | Peragaan | Catatan |
| ---: | --- | --- | --- | --- | --- | --- |
| 20 | Item masuk | Item Masuk | StockDocument | Selesai | `stok 1` |  |
| 21 | Item keluar | Item Keluar | StockDocument | Selesai | `stok 2` |  |
| 22 | Stok opname | Stok Opname | StockDocument | Selesai | `stok 5` |  |
| 23 | Transfer gudang dan cabang | Transfer Gudang | StockDocument, StockLayer | Selesai | `stok 3, 4` |  |
| 24 | Stok minimum | Stok Minimum | Item, StockBalance | Selesai | `stok 6` |  |
| 25 | Mutasi stok | Mutasi Stok, Kartu Stok Barang | StockMovement | Selesai | `stok 7` |  |

## Akuntansi

| No | Butir | Menu | Data | Status | Peragaan | Catatan |
| ---: | --- | --- | --- | --- | --- | --- |
| 26 | Kas masuk | Kas Masuk | CashTransaction | Selesai | `uang 5` |  |
| 27 | Kas keluar | Kas Keluar | CashTransaction | Selesai | `uang 5` |  |
| 28 | Transfer kas | Transfer Kas | CashTransaction | Selesai | `uang 5` |  |
| 29 | Jurnal | Jurnal | Journal, JournalLine | Selesai | `uang 6` |  |
| 30 | Saldo awal perkiraan | Saldo Awal Perkiraan | Journal | Selesai | `uang 1` |  |
| 31 | Saldo awal hutang dan piutang | Saldo Awal Hutang, Saldo Awal Piutang | Document | Selesai | `uang 2` |  |

## Proses data

| No | Butir | Menu | Data | Status | Peragaan | Catatan |
| ---: | --- | --- | --- | --- | --- | --- |
| 32 | Proses bulanan dan tahunan | Proses Bulanan dan Tahunan | ClosedPeriod, ItemMonthlyBalance | Selesai | `uang 7` |  |

## Laporan

| No | Butir | Menu | Data | Status | Peragaan | Catatan |
| ---: | --- | --- | --- | --- | --- | --- |
| 33 | Laporan master data | Laporan Master Data | dihitung dari transaksi | Selesai | `lap 6` |  |
| 34 | Laporan pembelian | Laporan Pembelian | dihitung dari transaksi | Selesai | `beli 3, 4` |  |
| 35 | Laporan penjualan | Laporan Penjualan | dihitung dari transaksi | Selesai | `lap 2` |  |
| 36 | Penjualan per supplier, komisi, dan kartu | Laporan Penjualan | dihitung dari transaksi | Selesai | `lap 2` |  |
| 37 | Laporan hutang dan piutang | Laporan Hutang Piutang | dihitung dari transaksi | Selesai | `lap 3` |  |
| 38 | Laporan persediaan | Laporan Persediaan | dihitung dari transaksi | Selesai | `lap 4` |  |
| 39 | Daftar perkiraan | Laporan Akuntansi | dihitung dari transaksi | Selesai | `lap 5` |  |
| 40 | Laporan kas | Laporan Akuntansi | dihitung dari transaksi | Selesai | `lap 5` |  |
| 41 | Laporan jurnal | Laporan Akuntansi | dihitung dari transaksi | Selesai | `lap 5` |  |
| 42 | Buku besar | Laporan Akuntansi | dihitung dari transaksi | Selesai | `lap 5` |  |
| 43 | Neraca saldo dan neraca lajur | Laporan Akuntansi | dihitung dari transaksi | Selesai | `lap 5` |  |
| 44 | Neraca dan laba rugi | Laporan Akuntansi | dihitung dari transaksi | Selesai | `lap 5` |  |

## Pengaturan

| No | Butir | Menu | Data | Status | Peragaan | Catatan |
| ---: | --- | --- | --- | --- | --- | --- |
| 45 | Mini printer (58 dan 80 mm) | Pengaturan Kasir | Setting | Selesai | `kasir 4` | Lewat browser, belum dicoba di printer struk |
| 46 | Customer display | Kasir > Layar pelanggan | Setting | **Sebagian** | `kasir 2` | Jendela kedua selesai; port serial tidak didukung |
| 47 | Pengaturan umum dan background | Pengaturan Umum, Tema & Background | Setting, AppImage | Selesai | `util 1` |  |
| 48 | Tema | Tema & Background | Setting | Selesai | `util 1` |  |
| 49 | Import dari Excel | Import Excel | ImportBatch | Selesai | `util 2` |  |
| 50 | Import dari iPos 3.x | Import iPos 3.x | ImportBatch | **Sebagian** | `util 3` | Belum teruji dengan berkas asli |
| 51 | Backup dan restore | Backup & Restore | berkas .wkb | Selesai | `util 4` |  |
| 52 | Pengaturan database | Pengaturan Database | database PostgreSQL | Selesai | `util 5` | Diartikan satu data usaha lengkap; perlu dipastikan ke pembimbing |

## Butir yang belum diterima

| No | Butir | Status |
| ---: | --- | --- |
| 53 sampai 68 | Namanya belum diberikan | Belum diperiksa |

## Ringkasan

| Status | Jumlah |
| --- | ---: |
| Selesai | 50 |
| Sebagian | 2 |
| Belum | 0 |
| Belum diperiksa | 16 |
| **Jumlah** | **68** |

Fitur "selesai" berarti berjalan menurut aturan yang dipakai proyek ini. Aturan yang belum dicocokkan dengan iPOS dicatat di `docs/keterbatasan.md`.
