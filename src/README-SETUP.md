# iPos Web — Professional UI & separated CRUD pages

Pembaruan ini mempertahankan struktur database, query Prisma, autentikasi, permission, dan server actions yang sudah ada. Fokus perubahan adalah memisahkan halaman daftar dari formulir tambah/edit serta merapikan tampilan tabel dan formulir.

## Perubahan

- Halaman daftar tidak lagi menampilkan form tambah/edit di atas tabel.
- Form tambah dan edit berada pada route tersendiri untuk Bank, E-Money, Grup Pelanggan, Gudang, Pelanggan, Sales, Supplier, Wilayah, Daftar Akun, Pengguna, dan Role.
- Setting Perkiraan dipisahkan menjadi halaman lihat dan halaman ubah.
- Nomor Transaksi dipisahkan menjadi halaman daftar format dan halaman ubah format.
- Satuan, Jenis, dan Merek tetap memakai editor terpisah yang sudah tersedia.
- Setelah penyimpanan tambah/edit berhasil, pengguna diarahkan kembali ke halaman daftar.
- Tabel memakai toolbar yang lebih rapi, empty state, pencarian, pagination, dan tampilan responsif.
- Navigasi dan aksi menggunakan ikon Lucide; komponen UI bergaya shadcn dan konfigurasi `components.json` tetap disertakan.

## Route tambah/edit

| Modul | Tambah | Edit |
|---|---|---|
| Bank | `/bank/tambah` | `/bank/[id]/edit` |
| E-Money | `/emoney/tambah` | `/emoney/[id]/edit` |
| Grup Pelanggan | `/grup/tambah` | `/grup/[id]/edit` |
| Gudang | `/gudang/tambah` | `/gudang/[id]/edit` |
| Pelanggan | `/pelanggan/tambah` | `/pelanggan/[id]/edit` |
| Sales | `/sales/tambah` | `/sales/[id]/edit` |
| Supplier | `/supplier/tambah` | `/supplier/[id]/edit` |
| Wilayah | `/wilayah/tambah` | `/wilayah/[id]/edit` |
| Daftar Akun | `/daftar-akun/tambah` | `/daftar-akun/[id]/edit` |
| Pengguna | `/pengguna/tambah` | `/pengguna/[id]/edit` |
| Role | `/role/tambah` | `/role/[id]/edit` |
| Satuan | `/satuan/tambah` | `/satuan/[id]/edit` |
| Jenis | `/jenis/tambah` | `/jenis/[id]/edit` |
| Merek | `/merek/tambah` | `/merek/[id]/edit` |

## Instalasi dependency

Arsip awal hanya berisi folder `src` dan `components.json`, bukan root project Next.js. Karena itu dependency tidak dapat dipasang otomatis dari arsip ini. Dari root project (folder yang memiliki `package.json`), pastikan dependency berikut tersedia:

```bash
npm install lucide-react
```

Konfigurasi shadcn tersedia pada `components.json` dan komponen UI yang disertakan di `src/components/ui`. Untuk menambah komponen shadcn lain melalui CLI, jalankan dari root project:

```bash
npx shadcn@latest add button input card badge separator
```

## Penerapan

1. Backup folder `src` project saat ini.
2. Extract ZIP dan salin folder `src` hasil revisi ke root project.
3. Salin `components.json` ke root project.
4. Jalankan `npm install`.
5. Jalankan `npm run dev` dan uji setiap menu sesuai role pengguna.

## Pengujian

File TypeScript/TSX telah diperiksa untuk kesalahan sintaks. Build Next.js penuh belum dapat dijalankan karena `package.json`, schema Prisma, dan konfigurasi root project tidak disertakan pada arsip sumber yang diberikan.
