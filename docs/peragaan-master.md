# Naskah peragaan Akses, Master, dan Item (sekitar 15 menit)

Dijalankan lewat layar Chrome pada 14 Desember 2026. Angka di bawah dari data contoh (`CTH...`) ditambah barang `UJ...` yang dibuat di naskah ini.

## Persiapan

1. `npx tsx prisma/data-contoh.ts`, lalu `npm run build` dan `npm run start`.
2. Masuk sebagai `admin`, pilih Cabang Utama.

## 1. Pengguna dan hak akses

1. **Role & Hak Akses > Tambah role**: `Role Uji`, centang Supplier lihat dan tambah saja.
2. **Pengguna > Tambah pengguna**: `ujiorang`, role `Role Uji`, Cabang Utama.
3. Masuk sebagai `ujiorang` di jendela samaran: menunya hanya Dashboard dan Supplier. Alamat `/item` ditolak.

## 2. Data perusahaan dan nomor transaksi

1. **Data Perusahaan**: isi nama dan alamat. Namanya tercetak di kepala laporan.
2. **Nomor Transaksi > Ubah**, jenis Kasir: pola `KSR-[DEPT]` ditolak karena tanpa penghitung. Pola `K-[DEPT]-[THN][BLN]-[CNT]` diterima, dan nota berikutnya bernomor `K-UTM-202612-0001`.

## 3. Master pendukung

1. **Supplier**, **Wilayah**, **Sales**, **Satuan** `lusin`, **Jenis**, **Bank**, dan **Gudang**: tambah satu data di masing-masing.
2. Tambah satuan `LUSIN` lagi: ditolak karena namanya sudah ada.
3. **Grup Pelanggan** `Grup Uji`: level harga `2`, diskon `10+5`. **Pelanggan** `Pelanggan Uji` di grup itu, tipe potongan **Potongan grup di tiap barang**.

## 4. Akun dan Setting Perkiraan

1. **Daftar Perkiraan > Kode Baru**: tipe Detail, kelompok Aktiva, kode `1199` (tersimpan sebagai `1-1199`), nama `Kas Uji`, centang Kas / Bank.
2. **Setting Perkiraan > Ubah**: isi kode akun yang tidak ada, misalnya `TIDAKADA`. Ditolak dengan nama pengaturannya.

## 5. Item, satuan, harga, dan diskon

| Kode | Isi |
| --- | --- |
| `UJ1` | Barang, satuan `pcs` dan `lusin` (12). Mode harga **berdasarkan jumlah**: mulai 1 = 2.000, mulai 10 = 1.800. Diskon Grup Uji `10+5` |
| `UJ2` | Barang. Mode **level pelanggan**: level 1 = 5.000, level 2 = 4.500 |
| `UJ3` | Barang, `pcs` dan `lusin` berbarcode `899000333`. Mode **berdasarkan satuan**: 1.500 dan 16.000 |
| `UJJ` | Jasa, 5.000 |
| `UJN` | Non Inventory, 3.000 |
| `UJR` | Rakitan berisi 2 `UJ1`, 4.500 |

Diskon lima tingkat, misalnya `1+2+3+4+5`, ditolak: paling banyak 4 tingkat.

## 6. Saldo awal item

**Saldo Awal Item > buat baru**, Gudang Utama: `UJ1` jumlah `30`, harga pokok `1000`. **Posting**, nilainya 30.000.

## 7. Bukti di kasir

1. Buka shift. Tanpa pelanggan, jual `UJJ`, `UJN`, `UJR`, `UJ1`, dan pindai `899000333`. Total **30.500**. `UJ3` memberi peringatan stok kurang, tetapi tetap bisa dijual.
2. Pelanggan `Pelanggan Uji`, jual `10*UJ1` dan `UJ2`. Harganya 1.800 dan 4.500, diskon `10+5`: 15.390 + 3.847,5 = **19.237,5**.

## 8. Kartu stok

**Kartu Stok Barang** `UJ1`: 30 masuk; keluar 2 (dari rakitan), 1, dan 10. Saldo **17**, nilai 17.000. Jasa dan Non Inventory tidak punya stok.

## 9. Komisi sales

Memakai data contoh (`npx tsx prisma/data-contoh.ts`): Andi Total faktur 1%, Citra Total faktur 2%. Bila data contoh dibuat sebelum 16 Desember 2026, migrasinya sudah mengubahnya menjadi seperti itu.

1. **Sales > Citra > Ubah**: sistem komisi **Perbarang harga jual**, nilai **Nominal**, komisi nominal `500`.
2. **Item > CTH001 > Satuan > pcs > Ubah**: isi **Komisi sales per satuan** `100`.
3. Kasir: `10*CTH001` dan `2*CTH002`, total 50.000, **Tambah sales** Andi dan Citra. Andi 1% x 50.000 = **500**. Citra 12 x 500 = **6.000**. Keduanya mendapat penuh, tidak dibagi.
4. **Sales > Citra > Ubah**: sistem komisi **Per item**. Kasir: `CTH001`, total 4.000, sales Andi dan Citra. Andi **40**, Citra **100**.
5. **Retur Penjualan** nota pertama, `CTH001` 4 pcs. Komisi berkurang: Andi 1% x 16.000 = **160**, Citra 4 x 500 = **2.000** (memakai sistem saat nota itu dibuat).
6. **Laporan Penjualan > Laporan Komisi Sales**: komisi bersih Andi **380**, Citra **4.100**, bila belum ada penjualan lain. Klik namanya untuk melihat tiap nota.
7. **Sales > Citra > Ubah**: sistem komisi **Tidak aktif**. Di kasir, sesudah Citra dipilih muncul isian **Komisi Rp** di samping namanya.

## Yang perlu dikatakan jujur bila ditanya

- Komisi dikali jumlah menurut satuan yang dijual: 1 dus dihitung 1, bukan isi pcs-nya. Seperti di iPOS, komisi langsung dijurnal: debit Beban Komisi Penjualan, kredit kas. Uang di laci shift tidak ikut dikurangi, jadi bila komisinya belum dibayar, kas di buku lebih kecil daripada uang yang ada.
- Urutan sumber diskon dan cara batas jumlah bertingkat perlu dicek di iPOS.
