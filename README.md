<div align="center">

![iPos Web](docs/images/banner.png)

# iPos Web

**Sistem kasir (POS) dan manajemen toko multi-cabang berbasis web.**
Cepat, aman, dan dirancang untuk toko dengan banyak cabang, gudang, dan pengguna.

![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![Prisma](https://img.shields.io/badge/Prisma-7-2D3748?logo=prisma&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)

[Fitur](#-fitur-utama) · [Tampilan](#-tampilan) · [Arsitektur](#-arsitektur) · [Instalasi](#-instalasi-cepat) · [Struktur](#-struktur-proyek) · [Roadmap](#-status--roadmap)

</div>

---

## ✨ Fitur Utama

| | Fitur | Keterangan |
|---|---|---|
| 🏢 | **Multi-cabang** | Satu akun bisa punya akses ke beberapa cabang; akses diperiksa ulang pada setiap request. |
| 🔐 | **Autentikasi aman** | Password di-hash bcrypt, sesi memakai token acak (disimpan sebagai hash SHA-256) dengan masa berlaku 8 jam, dan cookie `httpOnly`. |
| 🛡️ | **Role & hak akses** | Permission per modul (`supplier.view`, `bank.create`, …) atau `*` untuk akses penuh. Menu otomatis menyesuaikan hak pengguna. |
| 🗂️ | **Master data lengkap** | Supplier, Pelanggan, Sales, Grup Pelanggan, Wilayah, Gudang, Satuan, Jenis, Merek, Bank, E-Money. |
| 📒 | **Akuntansi** | Daftar akun berbentuk pohon dan *Setting Perkiraan* per cabang (pembelian, penjualan, kasir, item). |
| 🔢 | **Nomor transaksi fleksibel** | Format dapat diatur, contoh `[CNT]/KSR/[DEPT]/[BLNTHN]`, dengan reset bulanan. |
| 🖨️ | **Cetak laporan** | Cetak daftar master langsung dari halaman daftar. |
| 📦 | **Skema siap HPP FIFO** | Lapisan stok FIFO, stok boleh minus, harga bertingkat, serial number, dan promo. |
| 📱 | **Antarmuka responsif** | Tabel dengan pencarian, pagination, *empty state*; form tambah/edit dipisah di route sendiri. |

---

## 🖼️ Tampilan

> Gambar di bawah adalah **pratinjau ilustrasi** yang dibuat mengikuti desain aplikasi (warna, tata letak, dan menu), dengan data contoh. Ganti dengan tangkapan layar asli aplikasi Anda bila sudah dijalankan.

### Halaman Masuk
<div align="center">
<img src="docs/images/login.png" alt="Halaman login iPos Web" width="520">
</div>

### Dashboard
Ringkasan penjualan hari ini, item di bawah stok minimum, jumlah pengguna cabang, serta piutang jatuh tempo.

![Dashboard](docs/images/dashboard.png)

### Daftar Master Data
Setiap modul memiliki pola yang sama: toolbar pencarian, tabel, pagination, dan tombol **Tambah** yang membuka halaman form tersendiri.

![Daftar Supplier](docs/images/master.png)

---

## 🧭 Peta Modul

![Peta modul](docs/images/modules.png)

| Grup menu | Halaman |
|---|---|
| **Utama** | Dashboard |
| **Master Data** | Supplier · Pelanggan · Sales · Grup Pelanggan · Wilayah · Gudang · Satuan · Jenis · Merek · Bank · E-Money |
| **Akuntansi** | Daftar Akun · Setting Perkiraan |
| **Pengaturan** | Pengguna · Role & Hak Akses · Data Perusahaan · Nomor Transaksi |

---

## 🏗️ Arsitektur

![Arsitektur](docs/images/arch.png)

- **Next.js App Router** — halaman dirender di server (*Server Components*), perubahan data memakai *Server Actions*; tidak ada REST API terpisah.
- **Prisma 7 + `@prisma/adapter-pg`** — akses database bertipe aman dengan migrasi terversi.
- **PostgreSQL** — nilai uang memakai `Decimal(18,2)` dan kuantitas `Decimal(18,4)`; stok selalu disimpan dalam satuan dasar.
- **Guard di setiap halaman** — `requirePermission()` memastikan pengguna login, memiliki cabang aktif, dan punya hak akses; jika tidak, diarahkan ke `/login`, `/pilih-cabang`, atau `/ditolak`.

### Model data

![Model data](docs/images/erd.png)

### Perhitungan HPP (FIFO)

![HPP FIFO](docs/images/fifo.png)

---

## 🚀 Instalasi Cepat

### Prasyarat

- Node.js 20 atau lebih baru
- PostgreSQL (lokal atau layanan cloud)
- npm

### 1. Pasang dependency

```bash
npm install
```

### 2. Buat file `.env`

```env
DATABASE_URL="postgresql://USER:PASSWORD@localhost:5432/webkasir"
SEED_ADMIN_PASSWORD="ganti-dengan-password-kuat"
```

> `.env*` sudah masuk `.gitignore`, jangan di-commit.

### 3. Siapkan database

File konfigurasi Prisma proyek ini bernama `prisma7.config.ts`, jadi tambahkan opsi `--config` pada perintah Prisma:

```bash
# generate Prisma Client (hasil ke src/generated/prisma)
npx prisma generate --config prisma7.config.ts

# terapkan migrasi
npx prisma migrate deploy --config prisma7.config.ts

# isi data awal: cabang UTM, gudang GD, role Admin, dan user admin
npx tsx prisma/seed.ts
```

> 💡 Jika Anda mengganti nama `prisma7.config.ts` menjadi `prisma.config.ts`, opsi `--config` tidak diperlukan lagi.

### 4. Jalankan

```bash
npm run dev
```

Buka <http://localhost:3000> lalu masuk dengan:

| Username | Password |
|---|---|
| `admin` | nilai `SEED_ADMIN_PASSWORD` pada `.env` |

### Skrip npm

| Perintah | Fungsi |
|---|---|
| `npm run dev` | Mode pengembangan |
| `npm run build` | Build produksi |
| `npm run start` | Jalankan hasil build |
| `npm run lint` | Periksa kode dengan ESLint |

---

## 🗃️ Data awal (seed)

Skrip `prisma/seed.ts` bersifat *idempotent* (aman dijalankan berulang) dan membuat:

- Cabang **Cabang Utama** (kode `UTM`)
- Gudang **Gudang Utama** (kode `GD`)
- Role **Admin** dengan permission `*`
- Pengguna **admin** yang terhubung ke cabang utama

---

## 🧪 Skrip uji data

Folder `prisma/` berisi skrip uji manual yang dijalankan dengan `tsx` terhadap database pengembangan, misalnya:

```bash
npx tsx prisma/test-master.ts
npx tsx prisma/test-seribu.ts isi     # isi 1.000 satuan uji
npx tsx prisma/test-seribu.ts hapus   # bersihkan data uji
```

Skrip lain: `test-akun`, `test-bank`, `test-cabang2`, `test-gudang`, `test-nomor`, `test-pelanggan`, `test-supplier`, `test-tugas5`.

> ⚠️ Jalankan hanya pada database pengembangan, bukan produksi.

---

## 📁 Struktur Proyek

```text
web-kasir/
├── prisma/
│   ├── schema.prisma        # skema database (HPP FIFO, multi-cabang)
│   ├── migrations/          # riwayat migrasi
│   ├── seed.ts              # data awal
│   └── test-*.ts            # skrip uji data
├── src/
│   ├── app/
│   │   ├── login/           # autentikasi
│   │   ├── pilih-cabang/    # pemilihan cabang aktif
│   │   ├── supplier/ pelanggan/ sales/ grup/ wilayah/
│   │   ├── gudang/ satuan/ jenis/ merek/ bank/ emoney/
│   │   ├── daftar-akun/ perkiraan/   # akuntansi
│   │   ├── pengguna/ role/ perusahaan/ nomor/   # pengaturan
│   │   └── cetak/[master]/  # cetak daftar master
│   ├── components/          # app-shell, data-table, form, komponen UI
│   └── lib/                 # auth, session, permissions, numbering, prisma
├── prisma7.config.ts        # konfigurasi Prisma 7
└── package.json
```

Setiap modul master mengikuti pola route yang sama:

```text
/modul              → daftar (cari, pagination)
/modul/tambah       → form tambah
/modul/[id]/edit    → form ubah
```

---

## 🗺️ Status & Roadmap

- [x] Autentikasi, sesi, dan pemilihan cabang
- [x] Role & hak akses per modul
- [x] Master data (11 modul) dengan form tambah/edit terpisah
- [x] Daftar akun & setting perkiraan
- [x] Nomor transaksi dengan format kustom
- [x] Cetak daftar master
- [ ] Modul Item (harga bertingkat, satuan konversi, gambar)
- [ ] Pembelian, penjualan, dan retur
- [ ] Kasir POS, shift, dan pembayaran
- [ ] Stok: opname, transfer, laporan FIFO
- [ ] Jurnal otomatis dan laporan keuangan

Skema database untuk modul-modul yang belum dikerjakan sudah tersedia di `prisma/schema.prisma`.

---

## 🤝 Kontribusi

1. Fork repositori ini
2. Buat branch fitur: `git checkout -b fitur/nama-fitur`
3. Commit perubahan: `git commit -m "Tambah fitur ..."`
4. Push dan buka Pull Request

<div align="center">

Dibuat dengan ❤️ menggunakan Next.js, Prisma, dan PostgreSQL.

</div>
