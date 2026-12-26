<div align="center">

<img src="docs/images/banner.svg" alt="Kasirin: kasir, stok, dan pembukuan toko untuk banyak cabang" width="100%">

<br><br>

![Next.js](https://img.shields.io/badge/Next.js_16-000000?logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React_19-20232A?logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Prisma](https://img.shields.io/badge/Prisma_7-2D3748?logo=prisma&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS_4-06B6D4?logo=tailwindcss&logoColor=white)

[**Fitur**](#fitur) &nbsp;•&nbsp; [**Tampilan**](#tampilan) &nbsp;•&nbsp; [**Mulai cepat**](#mulai-cepat) &nbsp;•&nbsp; [**Arsitektur**](#arsitektur) &nbsp;•&nbsp; [**Pengujian**](#pengujian) &nbsp;•&nbsp; [**Dokumen**](#dokumen)

</div>

**Kasirin** adalah aplikasi kasir (POS) dan manajemen toko berbasis web untuk usaha dengan banyak cabang dan gudang. Setiap transaksi yang disimpan langsung mengubah stok, menghitung HPP, dan membuat jurnalnya, jadi laporan laba rugi dan neraca selalu mengikuti kejadian di toko.

<div align="center">

| 170 | 60 | 71 | 6 |
| :---: | :---: | :---: | :---: |
| jenis laporan | tabel database | skrip uji | cara bayar di kasir |

</div>

![Dashboard](docs/images/dashboard.png)

## Fitur

| | Modul | Yang bisa dilakukan |
| :---: | --- | --- |
| 🛒 | **Kasir** | Layar POS, shift dan kas laci, tahan transaksi, struk 58/80 mm, layar pelanggan, tukar poin |
| 📦 | **Master data** | Item dengan satuan konversi, harga bertingkat, diskon, promo, rakitan, dan gambar; supplier, pelanggan, sales, gudang, bank |
| 🚚 | **Pembelian** | Pesanan dengan uang muka, faktur, retur, pembayaran hutang, BG/cek, history harga beli |
| 🧾 | **Penjualan** | Penawaran, pesanan, faktur, retur, limit kredit, komisi sales, pembayaran piutang, faktur pajak |
| 🏬 | **Persediaan** | HPP FIFO, transfer antar gudang dan cabang, opname, kartu stok, stok minimum, nomor seri |
| 📒 | **Akuntansi** | Jurnal otomatis dan manual, kas, saldo awal, tutup bulan dan tahun |
| 📊 | **Laporan** | Penjualan, hutang piutang, stok, buku besar, laba rugi, neraca; cetak, CSV, dan Excel |
| ⚙️ | **Pengaturan** | Pengguna dan role, format nomor transaksi, tema, import Excel, backup dan restore |

<details>
<summary><b>Fitur tambahan yang patut dicoba</b></summary>
<br>

- **Poin pelanggan**: dikumpulkan dari belanja, ditukar dengan potongan di kasir atau barang hadiah.
- **Label barcode**: rancang ukuran sendiri, cetak ke printer label rol atau kertas lembaran.
- **Opname tanpa menutup toko**: posting hanya menambahkan selisih, jadi penjualan boleh tetap berjalan.
- **Transaksi bertanggal mundur**: HPP transaksi sesudahnya dihitung ulang, dengan [beberapa batasan](docs/keterbatasan.md).
- **Beberapa database usaha**: setiap usaha punya data terpisah dan bisa diganti dari aplikasi.

</details>

## Tampilan

> Tangkapan layar diambil sebelum aplikasi bernama Kasirin, jadi masih bertuliskan "Web Kasir".

| Daftar item | Halaman login |
| :---: | :---: |
| ![Daftar item](docs/images/master.png) | ![Halaman login](docs/images/login.png) |

## Mulai cepat

**Yang diperlukan:** Node.js 24 (versi yang dipakai saat pengembangan), npm, dan PostgreSQL.

**1. Ambil kode dan pasang dependency**

```bash
git clone https://github.com/masDanish/web-kasir.git
cd web-kasir
npm install
```

**2. Buat file `.env` di root proyek**

```env
DATABASE_URL="postgresql://USER:PASSWORD@localhost:5432/webkasir"
SEED_ADMIN_PASSWORD="isi-password-admin"
BACKUP_SECRET="minimal-32-karakter-acak"
# boleh kosong: BACKUP_DIR (bawaan folder backup), PG_BIN (folder bin PostgreSQL)
```

> [!IMPORTANT]
> Simpan salinan `BACKUP_SECRET`. Nilai ini menandatangani berkas backup, dan tanpa nilai yang sama berkasnya tidak bisa di-restore. Backup memakai `pg_dump` dan `pg_restore`, dan akun database perlu hak `CREATEDB`.

**3. Siapkan database**

```bash
npx prisma generate --config prisma7.config.ts
npx prisma migrate deploy --config prisma7.config.ts
npx tsx prisma/seed.ts
```

`seed.ts` aman dijalankan berulang. Isinya cabang `UTM`, gudang `GD`, role dan pengguna `admin`, serta 29 akun awal bila daftar akun masih kosong.

**4. Jalankan**

```bash
npm run dev
```

Buka <http://localhost:3000>, lalu masuk sebagai `admin` dengan password dari `SEED_ADMIN_PASSWORD`. 🎉

<details>
<summary><b>Ingin langsung ada isinya? Pasang data contoh</b></summary>
<br>

Jalankan berurutan, hanya di database pengembangan:

```bash
npx tsx prisma/data-contoh.ts      # barang, pelanggan, dan cabang kedua (kode CTH...)
npx tsx prisma/data-demo.ts        # pengguna demo-kasir, demo-gudang, demo-akuntansi
npx tsx prisma/data-transaksi.ts   # transaksi tiga cabang, sekitar 5 menit, sekali per database
```

`data-demo.ts` memerlukan `DEMO_PASSWORD` di `.env`.

</details>

## Arsitektur

```mermaid
flowchart LR
    B["🌐 Browser"] -->|"halaman & formulir"| N
    subgraph N["Next.js 16, App Router"]
        direction TB
        A["Server Components<br/>dan Server Actions"] --> P["Hak akses<br/>dan batas cabang"]
        P --> L["Logika bisnis<br/>src/lib"]
    end
    N --> O["Prisma 7"] --> D[("PostgreSQL")]
```

- **Satu transaksi database** untuk stok, pembayaran, dan jurnal: semuanya tersimpan atau tidak sama sekali.
- **Dihitung di server.** Harga, diskon, dan total dari browser tidak dipercaya.
- **Tanpa float.** Uang dan jumlah barang memakai `Decimal`, stok disimpan dalam satuan dasar.
- **Dokumen yang sudah diposting tidak diedit.** Koreksi lewat pembatalan dengan jurnal pembalik.
- **Keamanan.** Password di-hash dengan bcrypt. Sesi berlaku 8 jam, tokennya disimpan sebagai hash SHA-256 dan dikirim lewat cookie `httpOnly`.

Route di `src/app/api` hanya melayani kebutuhan layar, seperti pencarian, hitungan, dan ekspor.

### HPP FIFO

Barang yang masuk lebih dulu, keluar lebih dulu. Bila stok habis dan penjualan tetap berjalan, dipakai harga pokok master item.

![HPP FIFO](docs/images/fifo.png)

<details>
<summary><b>Model data (ringkas)</b></summary>
<br>

```mermaid
erDiagram
    Branch ||--o{ Document : memiliki
    Customer |o--o{ Document : membeli
    Supplier |o--o{ Document : memasok
    Document ||--o{ DocumentLine : berisi
    Item ||--o{ DocumentLine : dicatat
    Document ||--o{ PaymentAllocation : dilunasi
    Payment ||--o{ PaymentAllocation : dibagi
    Item ||--o{ StockMovement : bergerak
    Item ||--o{ StockLayer : berlapis
    StockMovement ||--o{ StockLayerUsage : memakai
    StockLayer |o--o{ StockLayerUsage : terpakai
    Branch ||--o{ Journal : mencatat
    Journal ||--o{ JournalLine : berisi
    Account ||--o{ JournalLine : didebit_dikredit
```

Skema lengkapnya ada di [`prisma/schema.prisma`](prisma/schema.prisma).

</details>

<details>
<summary><b>Struktur proyek</b></summary>
<br>

```text
prisma/
  schema.prisma       skema database
  migrations/         riwayat migrasi
  seed.ts             data awal
  data-*.ts           data contoh, pengguna demo, dan transaksi
  uji/                skrip uji
deploy/               berkas untuk VPS: systemd, Caddy, backup terjadwal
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
    report/           laporan dan ekspor
    import/ xlsx/     import Excel
    backup/           backup, restore, dan pengaturan database
prisma7.config.ts     konfigurasi Prisma
```

</details>

## Pengujian

| Perintah | Kegunaan |
| --- | --- |
| `npm run uji` | Semua skrip uji, lebih dari 10 menit |
| `npm run uji -- kas jurnal` | Sebagian saja |
| `npm run uji:akses` | Hak akses halaman, API, dan aksi lewat HTTP; jalankan `npm run build` dulu |
| `npm run lint` | Pemeriksaan kode |
| `npm run format` | Rapikan kode dengan Prettier |

Termasuk di dalamnya uji acak yang mencampur berbagai transaksi, lalu mencocokkan laporan dengan buku besar.

> [!WARNING]
> Jalankan hanya di database pengembangan. Skrip uji membuat lalu menghapus datanya sendiri.

## Dokumen

| Dokumen | Isi |
| --- | --- |
| 📘 [Panduan singkat](docs/panduan-singkat.md) | Cara memakai aplikasi |
| 🎬 [Skenario demo](docs/skenario-demo.md) | Satu alur dari barang baru sampai neraca, di dua cabang |
| ✅ [Matriks fitur](docs/matriks-fitur.md) | Status tiap butir dan tempat memperagakannya |
| 🚧 [Keterbatasan](docs/keterbatasan.md) | Yang belum selesai atau belum teruji |
| 🚀 [Deploy](docs/deploy.md) | Pemasangan di VPS Ubuntu |
| 🎓 [Naskah peragaan](docs) | Berkas `peragaan-*.md`, rinci untuk tiap modul |

## Status

Semua modul di atas sudah bisa dipakai secara lokal. Pemasangan di server serta percobaan dengan printer dan scanner sungguhan belum dilakukan. Rinciannya ditulis apa adanya di [Keterbatasan](docs/keterbatasan.md).
