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
3. **Grup Pelanggan** `Grup Uji`: level harga `2`, diskon `10+5`. **Pelanggan** `Pelanggan Uji` di grup itu.

## 4. Akun dan Setting Perkiraan

1. **Daftar Akun**: tambah `1199 Kas Uji`, tipe Aset, centang akun kas.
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

Memakai data contoh (`npx tsx prisma/data-contoh.ts`): Andi 1%, Citra 2%.

1. **Sales > Andi > Ubah**: isi **Komisi nominal per barang** `500`.
2. Kasir: `10*CTH001` dan `2*CTH002`, total 50.000, **Tambah sales** Andi dan Citra. Andi (1% x 50.000 + 2 barang x 500) / 2 = **750**. Citra 2% x 50.000 / 2 = **500**.
3. Kasir: `CTH001`, total 4.000, sales Andi. 40 + 500 = **540**.
4. **Laporan Penjualan > Laporan Komisi Sales**: Andi **1.290**, Citra **500**, bila belum ada penjualan lain. Klik namanya untuk melihat tiap nota.

## Yang perlu dikatakan jujur bila ditanya

- Komisi nominal dihitung sekali untuk tiap barang berbeda di nota, berapa pun jumlahnya, lalu dibagi rata antar sales. Cara membaginya perlu dicek di iPOS.
- Isian komisi per satuan di Item bisa diisi, tetapi **belum dipakai perhitungan**.
- Urutan sumber diskon dan cara batas jumlah bertingkat perlu dicek di iPOS.
