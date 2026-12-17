# Skenario demo (sekitar 20 menit)

Satu alur dari barang baru sampai neraca, di dua cabang. Semua barang dan nama di sini contoh, bukan data toko asli. Bagian 1 sampai 5 sudah dijalankan lewat layar di Chrome pada 14 Desember 2026, dan angkanya cocok dengan hitungan manual.

Peragaan lebih rinci tiap modul ada di `docs/peragaan-*.md`. Daftar semua butir ada di `docs/matriks-fitur.md`.

## Persiapan

1. Pakai database yang belum punya transaksi. Isi `DEMO_PASSWORD` di `.env`, lalu:

   ```bash
   npx tsx prisma/data-contoh.ts
   npx tsx prisma/data-demo.ts
   ```

2. `npm run build`, lalu `npm run start`.
3. Siapkan dua jendela browser: satu untuk `admin`, satu jendela samaran untuk akun demo.
4. Tanggal transaksi semuanya hari ini.

### Bila memakai data contoh transaksi

`npx tsx prisma/data-transaksi.ts` (sekali saja, sekitar 5 menit, sesudah dua skrip di atas) mengisi transaksi tiga cabang sejak tanggal 1 bulan lalu sampai hari ini. Dashboard, grafik, hutang piutang, dan semua laporan jadi berisi. Akibatnya angka Laba Rugi dan Neraca di bagian 5 **tidak** lagi sama dengan tabelnya, karena tercampur transaksi contoh; yang tetap cocok hanya angka barang `DEMO01` (Laporan Penjualan per Item dan Mutasi Stok). Untuk memperagakan tabel bagian 5 persis, pakai database tanpa transaksi.

Mencocokkan laporan dengan buku besar atas data itu: `npx tsx prisma/uji/periksa-contoh.ts` (hanya membaca).

## 1. Tanpa login ditolak (1 menit)

Buka `/laporan/akuntansi` sebelum masuk. Browser diarahkan ke halaman login. Sesudah itu masuk sebagai `admin`, pilih **Cabang Utama**.

## 2. Barang baru dan pembelian (4 menit)

1. **Master Data > Item**, tambah item: kode `DEMO01`, nama `Sabun Demo`, satuan `pcs`, harga pokok `7000`. Di **Harga**, tambah harga `10000`.
2. **Faktur Pembelian**: supplier `grosir`, `DEMO01` jumlah `20`, harga `7000`. Simpan draf, posting tanpa pembayaran. Hutang **140.000**.
3. **Bayar hutang** dari rincian fakturnya, tunai 140.000. Sisa hutang 0.

## 3. Penjualan (4 menit)

1. **Shift Kasir**: modal `100000`, buka shift.
2. **Kasir**: `5*DEMO01` Enter, `F10`, `F9`, Enter. Total **50.000**, struk keluar.
3. **Faktur Penjualan**: pelanggan `berkah`, `DEMO01` jumlah `4`. Posting tanpa pembayaran. Piutang **40.000**.
4. **Terima pembayaran** dari rincian fakturnya, transfer 40.000. Sisa piutang 0.

## 4. Cabang kedua (4 menit)

1. **Transfer Gudang**: dari Gudang Utama ke **Gudang Cabang Contoh**, `DEMO01` jumlah `6`. **Kirim barang**, nilainya **42.000**.
2. Klik nama pengguna > **Pindah cabang** > Cabang Contoh. Buka transfernya, **Terima kiriman**.
3. Buka shift, jual `2*DEMO01`. Total **20.000**.

## 5. Laporan cocok (4 menit)

**Laporan Akuntansi > Laba Rugi**, ganti pilihan cabangnya:

| | Cabang Utama | Cabang Contoh | Semua cabang |
| --- | ---: | ---: | ---: |
| Penjualan | 90.000 | 20.000 | 110.000 |
| HPP | 63.000 | 14.000 | 77.000 |
| Laba | 27.000 | 6.000 | 33.000 |

- Hitungan stok: 20 dibeli - 5 - 4 - 6 = **5** di Cabang Utama, 6 - 2 = **4** di Cabang Contoh. Lihat **Mutasi Stok**.
- **Neraca**, semua cabang: aset sama dengan kewajiban ditambah ekuitas, laba tahun berjalan **33.000**.
- Kas Toko di neraca minus 140.000, karena hutang dibayar sebelum ada saldo awal kas. Untuk menghindarinya, isi dulu **Saldo Awal Perkiraan** Kas Toko, atau bayar lewat transfer bank.

## 6. Hak akses (2 menit)

Di jendela samaran masuk sebagai:

| Akun | Yang bisa | Yang ditunjukkan ditolak |
| --- | --- | --- |
| `demo-kasir` | Kasir, nota, shift | `/laporan/akuntansi` |
| `demo-gudang` | Pembelian, persediaan, label | `/jurnal` |
| `demo-akuntansi` | Akuntansi, pembayaran, laporan | `/kasir` |

## 7. Penutup (1 menit)

Batalkan nota kasir sebagai `admin`: stok kembali, dan jurnal lama tetap ada bersama jurnal pembaliknya.

## Bila ditanya yang belum ada

Jawab jujur dari `docs/keterbatasan.md`.
