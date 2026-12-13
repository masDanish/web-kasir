![iPos Web](docs/images/banner.png)

# iPos Web

Aplikasi kasir (POS) dan manajemen toko berbasis web untuk usaha dengan beberapa cabang dan gudang. Dibangun dengan Next.js, Prisma, dan PostgreSQL.

## Fitur

- **Multi-cabang.** Satu pengguna bisa punya akses ke beberapa cabang. Akses cabang diperiksa ulang pada setiap request.
- **Autentikasi.** Password di-hash dengan bcrypt. Sesi memakai token acak yang disimpan sebagai hash SHA-256, berlaku 8 jam, dan dikirim lewat cookie `httpOnly`.
- **Role dan hak akses.** Permission per modul (misalnya `supplier.view`, `bank.create`), atau `*` untuk akses penuh. Menu menyesuaikan hak pengguna.
- **Master data.** Supplier, Pelanggan, Sales, Grup Pelanggan, Wilayah, Gudang, Satuan, Jenis, Merek, Bank, dan E-Money.
- **Akuntansi dasar.** Daftar akun berbentuk pohon dan Setting Perkiraan per cabang.
- **Nomor transaksi.** Format bisa diatur, misalnya `[CNT]/KSR/[DEPT]/[BLNTHN]`, dengan reset bulanan.
- **Cetak.** Daftar master bisa dicetak dari halamannya.

Skema database juga sudah menyiapkan HPP metode FIFO, harga bertingkat, serial number, dan promo. Halaman untuk fitur-fitur itu belum ada (lihat [Status](#status)).

## Tampilan

Gambar di bawah adalah pratinjau ilustrasi yang mengikuti desain aplikasi, dengan data contoh. Bukan tangkapan layar asli.

![Halaman login](docs/images/login.png)

![Dashboard](docs/images/dashboard.png)

![Daftar supplier](docs/images/master.png)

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
   ```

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

Skrip lain: `npm run build`, `npm run start`, `npm run lint`.

### Data awal

`prisma/seed.ts` aman dijalankan berulang. Skrip ini membuat cabang `UTM` (Cabang Utama), gudang `GD`, role `Admin` dengan permission `*`, dan pengguna `admin`.

### Skrip uji

Folder `prisma/` berisi skrip uji manual (`test-*.ts`) yang dijalankan dengan `tsx`, misalnya:

```bash
npx tsx prisma/data-uji/master.ts
npx tsx prisma/data-uji/seribu.ts isi
npx tsx prisma/data-uji/seribu.ts hapus
```

Jalankan hanya pada database pengembangan.

## Struktur proyek

```text
prisma/
  schema.prisma       skema database
  migrations/         riwayat migrasi
  seed.ts             data awal
  test-*.ts           skrip uji
src/
  app/                halaman dan server actions per modul
    login/ pilih-cabang/
    supplier/ pelanggan/ sales/ grup/ wilayah/
    gudang/ satuan/ jenis/ merek/ bank/ emoney/
    daftar-akun/ perkiraan/
    pengguna/ role/ perusahaan/ nomor/
    cetak/[master]/
  components/         app shell, tabel, form, komponen UI
  lib/                auth, session, permissions, numbering, prisma
prisma7.config.ts     konfigurasi Prisma
```

## Status

![Peta modul](docs/images/modules.png)

Sudah ada di antarmuka: login dan pilih cabang, role dan hak akses, 11 modul master data, daftar akun dan setting perkiraan, pengaturan pengguna, data perusahaan, nomor transaksi, dan cetak daftar master.

Baru ada di skema database, belum ada halamannya: Item (harga bertingkat, satuan konversi), pembelian dan penjualan, kasir POS dan shift, pembayaran, stok (opname, transfer, FIFO), serta jurnal.
