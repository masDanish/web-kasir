![Web Kasir](docs/images/banner.png)

# Web Kasir

Aplikasi kasir (POS) dan manajemen toko berbasis web untuk usaha dengan beberapa cabang dan gudang. Dibangun dengan Next.js, Prisma, dan PostgreSQL.

## Fitur

- **Multi-cabang.** Satu pengguna bisa punya akses ke beberapa cabang. Akses cabang diperiksa ulang pada setiap request.
- **Autentikasi.** Password di-hash dengan bcrypt. Sesi memakai token acak yang disimpan sebagai hash SHA-256, berlaku 8 jam, dan dikirim lewat cookie `httpOnly`.
- **Role dan hak akses.** Permission per modul (misalnya `supplier.view`, `bank.create`), atau `*` untuk akses penuh. Menu menyesuaikan hak pengguna.
- **Master data.** Supplier, Pelanggan, Sales, Grup Pelanggan, Wilayah, Gudang, Satuan, Jenis, Merek, Bank, dan E-Money.
- **Item.** Satuan konversi, harga bertingkat, diskon, rakitan, gambar, dan promo.
- **Pembelian dan penjualan.** Pesanan dengan uang muka, faktur, retur, pembayaran hutang dan piutang, limit kredit, dan history harga.
- **Kasir.** Layar POS, shift, tahan transaksi, struk 58/80 mm, dan layar pelanggan.
- **Persediaan.** HPP FIFO, item masuk dan keluar, transfer antar gudang dan cabang, opname, kartu stok, mutasi, dan stok minimum.
- **Akuntansi.** Daftar akun, Setting Perkiraan per cabang, kas, jurnal otomatis dan manual, saldo awal, serta proses bulanan dan tahunan.
- **Nomor transaksi.** Format bisa diatur, misalnya `[CNT]/KSR/[DEPT]/[BLNTHN]`, dengan reset bulanan.
- **Laporan.** 47 laporan dengan cetak dan ekspor CSV.
- **Utilitas.** Nama aplikasi, tema dan background, import Excel, backup dan restore, serta beberapa database usaha.
- **Cetak.** Daftar master bisa dicetak dari halamannya.

## Tampilan

Tangkapan layar aplikasi dengan data contoh.

![Halaman login](docs/images/login.png)

![Dashboard](docs/images/dashboard.png)

![Daftar item](docs/images/master.png)

Setiap modul master memakai pola yang sama:

```text
/modul              daftar, dengan pencarian dan pagination
/modul/tambah       form tambah
/modul/[id]/edit    form ubah
```

## Arsitektur

![Arsitektur](docs/images/arch.png)

- Halaman dirender di server dengan Server Components, dan perubahan data memakai Server Actions. Tidak ada REST API terpisah.
- Prisma 7 dengan `@prisma/adapter-pg` mengakses PostgreSQL.
- Uang disimpan sebagai `Decimal(18,2)` dan kuantitas sebagai `Decimal(18,4)`. Stok disimpan dalam satuan dasar.
- `requirePermission()` memeriksa login, cabang aktif, dan hak akses di setiap halaman. Jika gagal, pengguna diarahkan ke `/login`, `/pilih-cabang`, atau `/ditolak`.

### Model data

![Model data](docs/images/erd.png)

Diagram ini ringkasan. Skema lengkap ada di `prisma/schema.prisma`.

### HPP FIFO

![HPP FIFO](docs/images/fifo.png)

Stok keluar memakai lapisan masuk tertua lebih dulu. Stok boleh minus; jika lapisan habis, dipakai harga pokok master item. Angka pada diagram hanya contoh.

## Menjalankan

Prasyarat: Node.js 20 atau lebih baru, npm, dan PostgreSQL.

1. Pasang dependency.

   ```bash
   npm install
   ```

2. Buat file `.env` di root proyek.

   ```env
   DATABASE_URL="postgresql://USER:PASSWORD@localhost:5432/webkasir"
   SEED_ADMIN_PASSWORD="isi-password-admin"
   BACKUP_SECRET="minimal-32-karakter-acak"
   # boleh kosong: BACKUP_DIR (bawaan folder backup), PG_BIN (folder bin PostgreSQL)
   ```

   `BACKUP_SECRET` menandatangani berkas backup. Tanpa nilai yang sama, berkasnya tidak bisa di-restore, jadi simpan salinannya. Backup memakai `pg_dump` dan `pg_restore`, dan akun database perlu hak `CREATEDB`.

3. Siapkan database. Berkas konfigurasi Prisma di proyek ini bernama `prisma7.config.ts`, jadi perintah Prisma memakai opsi `--config`.

   ```bash
   npx prisma generate --config prisma7.config.ts
   npx prisma migrate deploy --config prisma7.config.ts
   npx tsx prisma/seed.ts
   ```

   Jika berkas diganti namanya menjadi `prisma.config.ts`, opsi `--config` tidak perlu lagi.

4. Jalankan server pengembangan.

   ```bash
   npm run dev
   ```

Buka <http://localhost:3000> dan masuk dengan username `admin` dan password sesuai `SEED_ADMIN_PASSWORD`.

Skrip lain: `npm run build`, `npm run start`, `npm run lint`, `npm run format`, `npm run uji`.

### Data awal

`prisma/seed.ts` aman dijalankan berulang. Skrip ini membuat cabang `UTM` (Cabang Utama), gudang `GD`, role `Admin` dengan permission `*`, pengguna `admin`, serta 28 akun awal dengan Setting Perkiraannya (hanya bila daftar akun masih kosong).

### Skrip uji

```bash
npm run uji                  # semua skrip uji
npm run uji -- kas jurnal    # sebagian
npm run build && npm run uji:akses  # hak akses lewat HTTP: semua halaman, API, dan aksi server
npx tsx prisma/data-contoh.ts  # isi data contoh (kode CTH...)
npx tsx prisma/data-demo.ts    # pengguna demo-kasir, demo-gudang, demo-akuntansi (perlu DEMO_PASSWORD)
```

Jalankan hanya pada database pengembangan. Data uji dihapus otomatis setelah selesai.

## Struktur proyek

```text
prisma/
  schema.prisma       skema database
  migrations/         riwayat migrasi
  seed.ts             data awal
  data-contoh.ts      data contoh untuk peragaan
  data-demo.ts        pengguna contoh tiap peran
  uji/                skrip uji
  data-uji/           skrip pengisi data uji
deploy/               berkas untuk VPS: systemd, Caddy, backup terjadwal, pembaruan
docs/                 panduan, naskah peragaan, dan gambar
src/
  app/                halaman dan server actions per modul
  components/         kerangka halaman, menu, ikon, tabel, formulir
  lib/
    core/             login, hak akses, database, nomor, tanggal, format
    catalog/          item, harga, diskon, promo, rakitan
    stock/            mesin stok FIFO dan dokumen persediaan
    accounting/       jurnal, kas, pelunasan, saldo awal, tutup periode
    purchase/ sales/ pos/
    points/ label/    poin pelanggan dan label barcode
    report/           laporan dan ekspor CSV
    import/ xlsx/     import Excel
    backup/           backup, restore, dan pengaturan database
prisma7.config.ts     konfigurasi Prisma
```

## Dokumen

| Dokumen | Isi |
| --- | --- |
| [Panduan singkat](docs/panduan-singkat.md) | Cara memakai aplikasi |
| [Skenario demo](docs/skenario-demo.md) | Satu alur dari barang baru sampai neraca, di dua cabang |
| [Matriks fitur](docs/matriks-fitur.md) | Status tiap butir dan tempat memperagakannya |
| [Keterbatasan](docs/keterbatasan.md) | Yang belum selesai atau belum teruji |
| [Deploy](docs/deploy.md) | Pemasangan di VPS Ubuntu |
| `docs/peragaan-*.md` | Naskah rinci tiap modul |

## Status

![Peta modul](docs/images/modules.png)

Selesai: master data, pembelian, penjualan, kasir, persediaan, keuangan, fitur khusus (nomor seri, poin pelanggan, cetak barcode), laporan, dan utilitas. Yang belum selesai atau belum teruji ditulis di [Keterbatasan](docs/keterbatasan.md).
